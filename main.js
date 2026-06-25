import http from "k6/http";
import { sleep, check } from "k6";
import { Counter } from "k6/metrics";

const TOTAL_SEARCHES = 50;
const CONCURRENT_USERS = 10;

export const options = {
  scenarios: {
    hotel_searches: {
      executor: "shared-iterations",
      vus: CONCURRENT_USERS,
      iterations: TOTAL_SEARCHES,
      maxDuration: "30m",
    },
  },
};

const BASE_URL = "https://localhost:7264";

// All suppliers to track in every search session
const TRACKED_SUPPLIERS = [
  "Gimmonix-Full-Results",
  "Gimmonix-Popular-Hotels-Price",
  "Static-Data-Popular-Hotels",
];

const destinationCodes = ["635886", "602148", "636081", "560176", "657756"];

// Session-level counters
const searchesStarted = new Counter("searches_started");
const searchesCompleted = new Counter("searches_completed");
const createSessionFailed = new Counter("create_session_failed");
const missingSessionKey = new Counter("missing_session_key");

// ── Per-supplier counters: Gimmonix-Full-Results ──────────────────────────────
const gimmonixFullWithResults = new Counter(
  "gimmonix_full_results_with_results",
);
const gimmonixFullWithoutResults = new Counter(
  "gimmonix_full_results_without_results",
);
const gimmonixFullNotFound = new Counter("gimmonix_full_results_not_found");

// ── Per-supplier counters: Gimmonix-Popular-Hotels-Price ──────────────────────
const gimmonixPopularWithResults = new Counter(
  "gimmonix_popular_hotels_price_with_results",
);
const gimmonixPopularWithoutResults = new Counter(
  "gimmonix_popular_hotels_price_without_results",
);
const gimmonixPopularNotFound = new Counter(
  "gimmonix_popular_hotels_price_not_found",
);

// ── Per-supplier counters: Static-Data-Popular-Hotels ────────────────────────
const staticDataWithResults = new Counter(
  "static_data_popular_hotels_with_results",
);
const staticDataWithoutResults = new Counter(
  "static_data_popular_hotels_without_results",
);
const staticDataNotFound = new Counter("static_data_popular_hotels_not_found");

// Lookup map — keyed by supplier name for quick access inside the VU loop
const SUPPLIER_COUNTERS = {
  "Gimmonix-Full-Results": {
    withResults: gimmonixFullWithResults,
    withoutResults: gimmonixFullWithoutResults,
    notFound: gimmonixFullNotFound,
  },
  "Gimmonix-Popular-Hotels-Price": {
    withResults: gimmonixPopularWithResults,
    withoutResults: gimmonixPopularWithoutResults,
    notFound: gimmonixPopularNotFound,
  },
  "Static-Data-Popular-Hotels": {
    withResults: staticDataWithResults,
    withoutResults: staticDataWithoutResults,
    notFound: staticDataNotFound,
  },
};

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomDestinationCode() {
  return destinationCodes[randomInt(0, destinationCodes.length - 1)];
}

function formatDate(date) {
  return date.toISOString().split("T")[0];
}

function buildRandomFutureDates() {
  const today = new Date();

  const daysFromToday = randomInt(7, 90);
  const nights = randomInt(3, 4);

  const fromDate = new Date(today);
  fromDate.setDate(today.getDate() + daysFromToday);

  const toDate = new Date(fromDate);
  toDate.setDate(fromDate.getDate() + nights);

  return {
    fdate: formatDate(fromDate),
    tdate: formatDate(toDate),
  };
}

function buildCreateSessionPayload() {
  const adults = randomInt(1, 3);
  const dates = buildRandomFutureDates();

  return {
    ProductType: 2,
    IsDomestic: false,
    Passengers: {
      TotalAdults: adults,
      TotalChildren: 0,
      TotalInfants: 0,
    },
    DestinationCode: randomDestinationCode(),
    Fdate: dates.fdate,
    Tdate: dates.tdate,
    Rooms: 1,
    IsGoogleSearch: false,
    adt1: adults,
    chd1: 0,
    inf1: 0,
  };
}

function extractSessionKey(response) {
  return (
    response.json("sessionKey") ||
    response.json("SessionKey") ||
    response.json("key") ||
    response.json("Key") ||
    response.json("searchSessionKey") ||
    response.json("SearchSessionKey")
  );
}

function isSearchComplete(body) {
  return body && body.isComplete === true;
}

function findSupplierByName(body, name) {
  if (!body || !Array.isArray(body.suppliers)) {
    return null;
  }
  return body.suppliers.find((s) => s.supplierName === name) || null;
}

export default function () {
  searchesStarted.add(1);

  const payload = buildCreateSessionPayload();

  console.log(
    `SEARCH START | VU=${__VU} | Destination=${payload.DestinationCode} | Fdate=${payload.Fdate} | Tdate=${payload.Tdate} | Adults=${payload.adt1}`,
  );

  const createSessionRes = http.post(
    `${BASE_URL}/api/hotels/createSearchSession`,
    JSON.stringify(payload),
    {
      headers: {
        "Content-Type": "application/json",
      },
    },
  );

  const createOk = check(createSessionRes, {
    "createSearchSession status is 200": (r) => r.status === 200,
  });

  if (!createOk) {
    createSessionFailed.add(1);
    console.log(
      `CREATE SESSION FAILED | Status=${createSessionRes.status} | Body=${createSessionRes.body}`,
    );
    return;
  }

  const sessionKey = extractSessionKey(createSessionRes);

  const hasSessionKey = check(sessionKey, {
    "sessionKey exists": (key) => !!key,
  });

  if (!hasSessionKey) {
    missingSessionKey.add(1);
    console.log(`MISSING SESSION KEY | Body=${createSessionRes.body}`);
    return;
  }

  let completedBody = null;
  let pollNumber = 0;

  while (true) {
    pollNumber++;

    const resultsRes = http.get(
      `${BASE_URL}/api/hotels/results?sessionKey=${sessionKey}`,
    );

    check(resultsRes, {
      "results status is 200": (r) => r.status === 200,
    });

    let body = null;

    try {
      body = resultsRes.json();
    } catch (e) {
      console.log(
        `JSON PARSE FAILED | Session=${sessionKey} | Poll=${pollNumber}`,
      );
    }

    if (isSearchComplete(body)) {
      completedBody = body;
      break;
    }

    sleep(2);
  }

  searchesCompleted.add(1);

  // ── Per-supplier results ──────────────────────────────────────────────────
  const supplierLines = [];

  for (const supplierName of TRACKED_SUPPLIERS) {
    const supplier = findSupplierByName(completedBody, supplierName);
    const counters = SUPPLIER_COUNTERS[supplierName];

    if (!supplier) {
      counters.notFound.add(1);
      supplierLines.push(`    [${supplierName}] NOT FOUND in response`);
    } else {
      const resultsCount = supplier.resultsCount || 0;
      const status = supplier.status || "N/A";
      const error = supplier.error || "";

      if (resultsCount > 0) {
        counters.withResults.add(1);
        supplierLines.push(
          `    [${supplierName}] Results=${resultsCount} | Status=${status}`,
        );
      } else {
        counters.withoutResults.add(1);
        const errorPart = error ? ` | Error=${error}` : "";
        supplierLines.push(
          `    [${supplierName}] ZERO RESULTS | Status=${status}${errorPart}`,
        );
      }
    }
  }

  // ── Total suppliers present in response (informational) ───────────────────
  const totalSuppliersInResponse = Array.isArray(completedBody.suppliers)
    ? completedBody.suppliers.length
    : 0;

  console.log(
    `SEARCH COMPLETED\n` +
      `  Session=${sessionKey}\n` +
      `  Destination=${payload.DestinationCode} | Fdate=${payload.Fdate} | Tdate=${payload.Tdate} | Adults=${payload.adt1}\n` +
      `  Polls=${pollNumber} | TotalSuppliersInResponse=${totalSuppliersInResponse}\n` +
      `  Supplier Results:\n` +
      supplierLines.join("\n"),
  );
}
