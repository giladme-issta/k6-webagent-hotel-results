# k6-webagent-hotel-results

# Installing k6 on Windows

## 1. Verify Winget is installed

Open PowerShell and run:

```powershell
winget --version
```

Example:

```text
v1.28.240
```

---

## 2. Search for the k6 package

```powershell
winget search k6
```

Expected result:

```text
k6    GrafanaLabs.k6
```

---

## 3. Install k6

> **Important:**  
> The correct package id is **GrafanaLabs.k6**.

```powershell
winget install GrafanaLabs.k6
```

The installer downloads and installs the MSI package.

---

## 4. Verify installation

Initially, running:

```powershell
k6 version
```

returned:

```text
k6 : The term 'k6' is not recognized...
```

This happened because the installation directory was **not added to the PATH**.

---

## 5. Locate k6.exe

Run:

```powershell
Get-ChildItem "C:\Program Files" -Recurse -Include k6.exe
```

Expected output:

```text
C:\Program Files\k6\k6.exe
```

---

## 6. Verify k6 using the full path

```powershell
& "C:\Program Files\k6\k6.exe" version
```

Example:

```text
k6.exe v2.0.0
```

---

## 7. Execute a k6 script

Example:

```powershell
& "C:\Program Files\k6\k6.exe" run --insecure-skip-tls-verify "C:\Users\<USER>\Desktop\k6 script\main.js"
```

`--insecure-skip-tls-verify` is required when running against a local HTTPS endpoint that uses the Visual Studio development certificate.

---

# Notes

- If `k6` is not recognized from PowerShell, either:
  - Use the full executable path, or
  - Add `C:\Program Files\k6` to the system `PATH`.

- Verify that the target API is running before executing the load test.




---

# Running a k6 Script

To execute a k6 script, use the following command:

```powershell
& "C:\Program Files\k6\k6.exe" run --insecure-skip-tls-verify "C:\Users\giladme\Desktop\k6 script\main.js"
```

### Command Explanation

| Parameter | Description |
|-----------|-------------|
| `&` | Executes the executable in PowerShell. |
| `"C:\Program Files\k6\k6.exe"` | Full path to the k6 executable. |
| `run` | Executes a k6 test script. |
| `--insecure-skip-tls-verify` | Ignores SSL certificate validation (useful when testing a local HTTPS API with a development certificate). |
| `"C:\Users\giladme\Desktop\k6 script\main.js"` | Path to the k6 JavaScript test script. |

### Example Output

```text
checks_succeeded...: 100%
http_req_failed....: 0.00%
searches_started...: 100
searches_completed.: 100
gimmonix_full_with_results....: 74
gimmonix_full_without_results.: 26
```
