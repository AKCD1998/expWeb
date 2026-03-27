# Thai Smartcard MQTT Web App

## What This App Is For

This is a small experimental static web app for testing Thai smartcard-reader integration in the browser.

It is meant for:

- current experimentation against the real local reader stack
- payload inspection and event normalization
- UI and flow validation before in-house production work
- GitHub Pages style frontend hosting later, with localhost integration still happening on the end-user machine

## Confirmed Current Architecture

The current confirmed workflow is:

```text
smartcard reader
  -> local Mosquitto broker
  -> browser via localhost WebSocket
  -> website/backend
```

Confirmed endpoints from the reader stack:

- MQTT TCP: `127.0.0.1:10883`
- MQTT over WebSocket: `ws://localhost:10884/mqtt`
- Topic: `moph/ict/mqtt`

The prototype connects directly from the browser to `ws://localhost:10884/mqtt` and subscribes to `moph/ict/mqtt`.

## Why EFormAgent Is Diagnostic Only Here

This prototype does not assume EFormAgent is part of the working smartcard pipeline.

The confirmed MQTT-over-WebSocket path already works without it:

- smartcard reader publishes to the local broker
- browser listens to localhost WebSocket MQTT directly
- frontend can react to card events in-browser

The app still includes an EFormAgent diagnostic panel because:

- a localhost helper might exist on some machines
- it may become relevant for future local-agent integrations
- it is useful to observe whether likely endpoints respond at all

Important limitation:

- a browser probe only tests reachability from browser JavaScript
- it does not prove the agent is the real business integration path
- it does not prove permissions, privileged behavior, or app-level usefulness by itself

## Deliverables In This Folder

- `index.html`
- `styles.css`
- `app.js`
- `README.md`

## Features Included

- direct browser MQTT connection to `ws://localhost:10884/mqtt`
- subscription to `moph/ict/mqtt`
- visible broker states: `disconnected`, `connecting`, `connected`, `error`
- normalized smartcard states:
  - `WAITING`
  - `CARD_ENTERED`
  - `READING`
  - `DATA_RETRIEVED`
  - `CARD_REMOVED`
  - `ERROR`
  - `UNKNOWN_EVENT`
- latest card field display for common fields such as `cid / pid`, names, birth date, gender, issue date, expire date, issuer, and address
- raw payload debug panel
- event timeline with newest items first
- manual textarea for notes or manual test payloads
- EFormAgent diagnostic and probe panel
- mock test mode with sample buttons for `CARD_ENTERED`, `DATA_RETRIEVED`, and `CARD_REMOVED`

## MQTT Library Choice

The app uses the browser build of MQTT.js from a CDN:

- `https://unpkg.com/mqtt/dist/mqtt.min.js`

Why:

- very small setup cost
- works well for a static prototype
- no bundler or framework required

If later production needs stricter dependency control, the MQTT client can be vendored locally instead of using the CDN.

## How To Run Locally

Serve the folder from a simple static server.

Example with Python:

```bash
cd C:\Users\scgro\OneDrive\Desktop\expWeb
python -m http.server 8080
```

Then open:

```text
http://localhost:8080
```

Recommended test flow:

1. Make sure the smartcard reader stack and local Mosquitto broker are already running on the test machine.
2. Open the app in the browser.
3. Confirm the page attempts to connect to `ws://localhost:10884/mqtt`.
4. Watch the connection badge and timeline.
5. Insert a card and inspect normalized state changes, interpreted fields, and raw payloads.
6. If no hardware is available, enable mock mode and use the sample buttons.

## GitHub Pages Notes

This frontend is structured as a static site, so it can be hosted on GitHub Pages later.

Important distinction:

- GitHub Pages can host the frontend files
- GitHub Pages cannot host `localhost` services
- the browser can only reach `ws://localhost:10884/mqtt` or `http://localhost:8189` on the end-user machine that is actually running the reader stack or local agent

So the deployment model is:

- frontend comes from GitHub Pages
- localhost MQTT or localhost agent access still happens on the user's own machine

## Browser And Security Limitations

### 1. Mixed content and HTTPS pages

If the frontend is served from HTTPS, browsers may block insecure localhost calls such as:

- `ws://localhost:10884/mqtt`
- `http://localhost:8189`

Behavior can vary by browser and policy, but this is a real deployment risk.

### 2. CORS on localhost agent probes

The EFormAgent diagnostic uses browser `fetch()`.

That means:

- a localhost service might exist
- but the browser may still hide the response from JavaScript because of CORS

In that case the UI reports `blocked by CORS` instead of failing silently.

### 3. Browser-level localhost access rules

Some browser environments, extensions, enterprise policies, or security products can interfere with:

- localhost WebSocket access
- localhost HTTP fetches
- insecure-to-secure cross-scheme behavior

So successful behavior in one browser does not guarantee identical behavior in another.

### 4. Raw payload format may vary

The MQTT payload shape is treated defensively.

The app tries to infer events and fields from common keys such as:

- `event`
- `type`
- `status`
- `action`
- `message`
- `data`
- common field names like `cid`, `th_fullname`, `en_fullname`, `dob`, `gender`, `issue_date`, `expire_date`, `address`

Malformed JSON should not crash the UI.

## Production Direction Recommendation

If future production needs more control or reliability, consider adding a small local bridge or backend helper for:

- controlled normalization of payloads
- more reliable localhost-to-frontend transport
- authentication and authorization rules
- stable handling of CORS, HTTPS, and browser security constraints
- better observability than a pure browser-only probe

## Notes About The UI

- The app is plain vanilla HTML, CSS, and JavaScript only.
- Files are separated for easy reading and future refactor.
- The layout is tuned for live testing on a laptop browser.
- The app keeps a visible current state badge, timestamp, payload log, and debug panel for reader-side experimentation.
