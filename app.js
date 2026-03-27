(() => {
  const DEFAULTS = {
    brokerUrl: "ws://localhost:10884/mqtt",
    topic: "moph/ict/mqtt",
    agentBaseUrl: "http://localhost:8189",
    agentPaths: "/api/smartcard/read, /api/health, /",
    debugLimit: 18000,
    maxTimelineEntries: 80
  };

  const STATES = {
    WAITING: "WAITING",
    CARD_ENTERED: "CARD_ENTERED",
    READING: "READING",
    DATA_RETRIEVED: "DATA_RETRIEVED",
    CARD_REMOVED: "CARD_REMOVED",
    ERROR: "ERROR",
    UNKNOWN_EVENT: "UNKNOWN_EVENT"
  };

  const STATUS_CLASS_MAP = {
    WAITING: "badge-waiting",
    CARD_ENTERED: "badge-card-entered",
    READING: "badge-reading",
    DATA_RETRIEVED: "badge-data-retrieved",
    CARD_REMOVED: "badge-card-removed",
    ERROR: "badge-error",
    UNKNOWN_EVENT: "badge-unknown"
  };

  const BROKER_CLASS_MAP = {
    disconnected: "badge-disconnected",
    connecting: "badge-connecting",
    connected: "badge-connected",
    error: "badge-error"
  };

  const GENDER_MAP = {
    "1": "1 / male",
    "2": "2 / female"
  };

  const NAME_TITLES = new Set(["mr", "mrs", "ms", "miss", "master", "dr", "นาย", "นาง", "นางสาว", "ด.ช.", "ด.ญ."]);

  const MOCK_PAYLOADS = {
    entered: {
      event: "CARD_ENTERED",
      status: "CARD_ENTERED",
      data: { reader: "Mock USB Reader" }
    },
    data: {
      event: "DATA_RETRIEVED",
      status: "DATA_RETRIEVED",
      data: {
        cid: "1103000134333",
        th_fullname: "Thai#Test##User",
        en_fullname: "Mr.#Demo##User",
        dob: "25410505",
        gender: "1",
        issuer: "Mock District Office",
        issue_date: "25680502",
        expire_date: "25760504",
        address: "99 Test Avenue, Bangkok"
      }
    },
    removed: {
      event: "CARD_EXITED",
      message: "card exit"
    }
  };

  const state = {
    client: null,
    brokerState: "disconnected",
    currentStatus: STATES.WAITING,
    lastSource: "none",
    lastUpdated: "",
    displayedCard: createEmptyCardSnapshot(),
    lastPhotoSrc: "",
    manualDisconnect: false
  };

  const dom = {};

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    cacheDom();
    populateDefaults();
    bindEvents();
    renderBrokerState("disconnected", "Ready to connect to the local broker.");
    renderCurrentState(STATES.WAITING, "Waiting for card or MQTT events.");
    renderCardSnapshot();
    renderRawPayload("No payload received yet.");
    updateSourceLabels();

    if (!window.mqtt || typeof window.mqtt.connect !== "function") {
      renderBrokerState("error", "MQTT client script failed to load from the CDN.");
      addTimelineEntry("error", "MQTT library unavailable. The CDN script did not expose window.mqtt.", "error");
      return;
    }

    connectBroker();
  }

  function cacheDom() {
    [
      "currentStatusBadge", "currentStatusText", "lastUpdated", "dataSourceLabel",
      "brokerStateBadge", "brokerStatusText", "brokerUrlInput", "topicInput",
      "connectButton", "disconnectButton", "setWaitingButton", "cidValue",
      "firstNameValue", "lastNameValue", "fullNameValue", "thaiNameValue",
      "englishNameValue", "birthDateValue", "genderValue", "issueDateValue",
      "expireDateValue", "issuerValue", "addressValue", "cardPhoto", "photoStatus",
      "clearCardButton", "manualInput", "applyManualButton", "clearManualButton",
      "manualStatusLine", "timelineList", "clearLogsButton", "rawPayloadOutput",
      "agentBaseUrlInput", "agentPathsInput", "probeAgentButton", "agentProbeResults",
      "mockModeToggle", "mockEnteredButton", "mockDataButton", "mockRemovedButton"
    ].forEach((id) => {
      dom[id] = document.getElementById(id);
    });
  }

  function populateDefaults() {
    dom.brokerUrlInput.value = DEFAULTS.brokerUrl;
    dom.topicInput.value = DEFAULTS.topic;
    dom.agentBaseUrlInput.value = DEFAULTS.agentBaseUrl;
    dom.agentPathsInput.value = DEFAULTS.agentPaths;
  }

  function bindEvents() {
    dom.connectButton.addEventListener("click", connectBroker);
    dom.disconnectButton.addEventListener("click", () => disconnectBroker(true));
    dom.setWaitingButton.addEventListener("click", () => {
      renderCurrentState(STATES.WAITING, "Reset by the operator. Waiting for the next event.");
      addTimelineEntry("status reset", "Current state badge reset to WAITING.", "info");
    });

    dom.clearCardButton.addEventListener("click", clearCardSnapshot);
    dom.applyManualButton.addEventListener("click", applyManualPayload);
    dom.clearManualButton.addEventListener("click", () => {
      dom.manualInput.value = "";
      updateSourceLabels();
      addTimelineEntry("manual input cleared", "Textarea content cleared.", "info");
    });

    dom.clearLogsButton.addEventListener("click", clearTimeline);
    dom.probeAgentButton.addEventListener("click", probeEFormAgent);

    dom.mockModeToggle.addEventListener("change", () => {
      const enabled = dom.mockModeToggle.checked;
      setMockButtonsEnabled(enabled);
      addTimelineEntry(enabled ? "mock mode enabled" : "mock mode disabled", enabled ? "Mock payload buttons are available." : "Mock payload buttons were turned off.", "info");
    });

    dom.mockEnteredButton.addEventListener("click", () => runMockPayload("entered"));
    dom.mockDataButton.addEventListener("click", () => runMockPayload("data"));
    dom.mockRemovedButton.addEventListener("click", () => runMockPayload("removed"));
  }

  function connectBroker() {
    if (!window.mqtt || typeof window.mqtt.connect !== "function") {
      renderBrokerState("error", "MQTT library is not available in this browser session.");
      return;
    }

    const brokerUrl = dom.brokerUrlInput.value.trim() || DEFAULTS.brokerUrl;
    const topic = dom.topicInput.value.trim() || DEFAULTS.topic;

    if (state.client) {
      disconnectBroker(false);
    }

    state.manualDisconnect = false;
    renderBrokerState("connecting", `Opening WebSocket connection to ${brokerUrl}.`);
    addTimelineEntry("websocket connecting", `Connecting to ${brokerUrl}.`, "info");

    const clientId = `smartcard-web-${Math.random().toString(16).slice(2, 10)}`;
    const client = window.mqtt.connect(brokerUrl, {
      clientId,
      clean: true,
      connectTimeout: 5000,
      keepalive: 30,
      reconnectPeriod: 3000,
      resubscribe: true
    });

    state.client = client;

    client.on("reconnect", () => {
      if (state.manualDisconnect) {
        return;
      }
      renderBrokerState("connecting", `Retrying connection to ${brokerUrl}.`);
      addTimelineEntry("websocket connecting", "Retrying broker connection.", "warn");
    });

    client.on("connect", () => {
      renderBrokerState("connected", `Connected to ${brokerUrl}. Subscribing to ${topic}.`);
      addTimelineEntry("websocket connected", `Connected as ${clientId}.`, "success");

      client.subscribe(topic, (error) => {
        if (error) {
          renderBrokerState("error", `Connected, but subscribe failed for ${topic}: ${error.message}`);
          addTimelineEntry("error", `Subscribe failed for ${topic}: ${error.message}`, "error");
          return;
        }

        renderBrokerState("connected", `Connected and subscribed to ${topic}.`);
        addTimelineEntry("subscribed to topic", `Subscribed to ${topic}.`, "success");
        if (state.currentStatus !== STATES.ERROR && state.currentStatus !== STATES.UNKNOWN_EVENT) {
          renderCurrentState(
            STATES.WAITING,
            "Broker connected. Waiting for card activity. If the card was already inserted before this page connected, remove and reinsert it."
          );
        }
      });
    });

    client.on("message", (receivedTopic, payload) => {
      const rawText = payload ? payload.toString() : "";
      addTimelineEntry("mqtt message received", `Topic ${receivedTopic}, ${rawText.length} bytes.`, "info");
      handleIncomingPayload(rawText, "mqtt", { topic: receivedTopic });
    });

    client.on("close", () => {
      renderBrokerState("disconnected", state.manualDisconnect ? "Broker connection closed manually." : "Socket closed. MQTT.js will retry while the page stays open.");
      addTimelineEntry("websocket disconnected", state.manualDisconnect ? "Disconnected manually." : "Socket closed.", state.manualDisconnect ? "info" : "warn");
    });

    client.on("offline", () => {
      renderBrokerState("disconnected", `Broker ${brokerUrl} is offline or unreachable.`);
      addTimelineEntry("websocket disconnected", "Broker reported offline.", "warn");
    });

    client.on("error", (error) => {
      renderBrokerState("error", `MQTT error: ${error.message || "Unknown error"}`);
      addTimelineEntry("error", `MQTT error: ${error.message || "Unknown error"}`, "error");
    });
  }

  function disconnectBroker(manual) {
    if (!state.client) {
      if (manual) {
        renderBrokerState("disconnected", "Broker connection already closed.");
      }
      return;
    }

    state.manualDisconnect = manual;
    const activeClient = state.client;
    state.client = null;
    activeClient.end(true);

    if (manual) {
      renderBrokerState("disconnected", "Disconnected from the local broker.");
    }
  }

  function handleIncomingPayload(input, source, metadata = {}) {
    const normalized = normalizePayload(input, metadata);
    const canAffectDisplay = source !== "manual" || normalized.parseError === "" || hasMeaningfulCardData(normalized.fields) || normalized.state !== STATES.UNKNOWN_EVENT;

    if (normalized.parseError) {
      addTimelineEntry("parse error", normalized.parseError, "warn");
    }

    if (canAffectDisplay) {
      state.lastSource = source;
      state.lastUpdated = normalized.timestamp;

      if (hasMeaningfulCardData(normalized.fields)) {
        state.displayedCard = { ...state.displayedCard, ...normalized.fields };
      }

      if (normalized.imageSrc) {
        state.lastPhotoSrc = normalized.imageSrc;
      }

      renderCurrentState(normalized.state, buildStatusCopy(normalized, source));
      updateLastUpdated(normalized.timestamp);
      updateSourceLabels();
      renderCardSnapshot();
    }

    renderRawPayload(normalized.debugText);
    maybeLogStateEvent(normalized.state, normalized.eventLabel);
  }

  function normalizePayload(input, metadata = {}) {
    const rawText = typeof input === "string" ? input : safeStringify(input);
    const parseAttempt = tryParseJson(rawText);
    const parsed = typeof input === "object" && input !== null ? input : parseAttempt.value;
    const entries = collectEntries(parsed);
    const fields = extractCardFields(entries);
    const eventLabel = findScalarValue(entries, ["event", "type", "status", "action", "state"]) || "";
    const fallbackText = [eventLabel, findScalarValue(entries, ["message", "detail", "description", "error"]), rawText].filter(Boolean).join(" | ");
    const timestamp = formatTimestamp(findScalarValue(entries, ["timestamp", "time", "event_time", "created_at", "updated_at", "ts"]));
    const stateGuess = inferNormalizedState(fallbackText, fields);
    const imageSrc = buildImageSource(findScalarValue(entries, ["photo", "image", "photo_base64", "image_base64", "photoData", "imageData"]));

    return {
      rawText,
      parsed,
      parseError: parseAttempt.error,
      debugText: buildDebugText(rawText, parsed, metadata),
      timestamp,
      state: stateGuess,
      eventLabel: eventLabel || stateGuess,
      fields,
      imageSrc
    };
  }

  function tryParseJson(rawText) {
    const trimmed = String(rawText || "").trim();
    if (!looksLikeJson(trimmed)) {
      return { value: null, error: "" };
    }
    try {
      return { value: JSON.parse(trimmed), error: "" };
    } catch (error) {
      return { value: null, error: `JSON parse failed: ${error.message}` };
    }
  }

  // Payloads can vary a lot, so this walks nested objects and lets the app look
  // for common keys without requiring one exact JSON schema.
  function collectEntries(value, depth = 0, entries = []) {
    if (!value || depth > 4 || entries.length > 160) {
      return entries;
    }

    if (Array.isArray(value)) {
      value.slice(0, 16).forEach((item) => collectEntries(item, depth + 1, entries));
      return entries;
    }

    if (!isPlainObject(value)) {
      return entries;
    }

    Object.entries(value).forEach(([key, entryValue]) => {
      entries.push({ key, normalizedKey: normalizeKey(key), value: entryValue });
      if (isPlainObject(entryValue) || Array.isArray(entryValue)) {
        collectEntries(entryValue, depth + 1, entries);
      }
    });

    return entries;
  }

  function extractCardFields(entries) {
    const cid = cleanFieldValue(findScalarValue(entries, ["cid", "pid", "citizen_id", "citizenid", "card_id", "cardid"]));
    const thaiName = cleanFieldValue(findScalarValue(entries, ["th_fullname", "thai_fullname", "thai_name", "name_th", "fullname_th"]));
    const englishName = cleanFieldValue(findScalarValue(entries, ["en_fullname", "english_fullname", "english_name", "name_en", "fullname_en"]));
    const explicitFullName = cleanFieldValue(findScalarValue(entries, ["fullname", "full_name", "name"]));
    const derivedNames = deriveNames(
      cleanFieldValue(findScalarValue(entries, ["first_name", "firstname", "given_name", "givenname"])),
      cleanFieldValue(findScalarValue(entries, ["last_name", "lastname", "surname", "family_name", "familyname"])),
      explicitFullName || englishName || thaiName
    );

    return {
      cid,
      firstName: derivedNames.firstName,
      lastName: derivedNames.lastName,
      fullName: explicitFullName || thaiName || englishName || derivedNames.fullName,
      thaiName,
      englishName,
      birthDate: cleanFieldValue(findScalarValue(entries, ["dob", "birth_date", "birthdate", "date_of_birth", "dateofbirth"])),
      gender: cleanFieldValue(findScalarValue(entries, ["gender", "sex"])),
      issueDate: cleanFieldValue(findScalarValue(entries, ["issue_date", "issuedate", "date_of_issue", "dateofissue"])),
      expireDate: cleanFieldValue(findScalarValue(entries, ["expire_date", "expiry_date", "expiredate", "expirydate", "date_of_expiry"])),
      issuer: cleanFieldValue(findScalarValue(entries, ["issuer", "card_issuer", "cardissuer"])),
      address: cleanFieldValue(findScalarValue(entries, ["address", "full_address", "addr"]))
    };
  }

  function findScalarValue(entries, aliases) {
    const normalizedAliases = aliases.map(normalizeKey);
    for (const alias of normalizedAliases) {
      const match = entries.find((entry) => entry.normalizedKey === alias && isScalar(entry.value));
      if (match && cleanFieldValue(match.value)) {
        return match.value;
      }
    }
    return "";
  }

  function inferNormalizedState(text, fields) {
    const haystack = String(text || "").toLowerCase();
    const hasFields = hasMeaningfulCardData(fields);

    if (/(error|exception|failed|failure|disconnect error)/.test(haystack)) {
      return STATES.ERROR;
    }
    if (/(card_removed|card_exited|card_exit|card removed|card exit|removed|disconnect)/.test(haystack)) {
      return STATES.CARD_REMOVED;
    }
    if (/(data_retrieved|image_retrieved|data retrieved|read complete|card data)/.test(haystack) || hasFields) {
      return STATES.DATA_RETRIEVED;
    }
    if (/(reading|read card|select applet|retrieving|processing)/.test(haystack)) {
      return STATES.READING;
    }
    if (/(card_entered|card entered|card insert|inserted)/.test(haystack)) {
      return STATES.CARD_ENTERED;
    }
    if (/(waiting|wait for card|wait card|jsmartcard_starting|ready)/.test(haystack)) {
      return STATES.WAITING;
    }
    return STATES.UNKNOWN_EVENT;
  }

  function buildStatusCopy(normalized, source) {
    const sourceText = formatSource(source);
    switch (normalized.state) {
      case STATES.WAITING:
        return `Waiting for the next card event via ${sourceText}.`;
      case STATES.CARD_ENTERED:
        return `Card detected from ${sourceText}. Waiting for reader data.`;
      case STATES.READING:
        return `Reader activity detected from ${sourceText}.`;
      case STATES.DATA_RETRIEVED:
        return `Card data retrieved from ${sourceText}.`;
      case STATES.CARD_REMOVED:
        return `Card removal event detected from ${sourceText}.`;
      case STATES.ERROR:
        return `An error-like event was detected from ${sourceText}.`;
      default:
        return `Payload received from ${sourceText}, but the event type was not recognized.`;
    }
  }

  function maybeLogStateEvent(normalizedState, eventLabel) {
    switch (normalizedState) {
      case STATES.CARD_ENTERED:
        addTimelineEntry("card entered", eventLabel || "Card insert event received.", "success");
        break;
      case STATES.DATA_RETRIEVED:
        addTimelineEntry("data retrieved", eventLabel || "Card data payload received.", "success");
        break;
      case STATES.CARD_REMOVED:
        addTimelineEntry("card removed", eventLabel || "Card removal event received.", "warn");
        break;
      case STATES.ERROR:
        addTimelineEntry("error", eventLabel || "Error event received.", "error");
        break;
      default:
        break;
    }
  }
  function applyManualPayload() {
    const manualText = dom.manualInput.value.trim();
    if (!manualText) {
      addTimelineEntry("manual input skipped", "Textarea is empty, so no test payload was applied.", "warn");
      return;
    }
    addTimelineEntry("manual test payload", "Textarea content applied as a local test payload.", "success");
    handleIncomingPayload(manualText, "manual", { topic: "manual/test" });
  }

  function runMockPayload(kind) {
    if (!dom.mockModeToggle.checked) {
      return;
    }
    const payload = { ...MOCK_PAYLOADS[kind], timestamp: new Date().toISOString() };
    addTimelineEntry(`mock ${kind}`, `Injected mock ${payload.event || kind} payload.`, "success");
    handleIncomingPayload(payload, "mock", { topic: "mock/test" });
  }

  async function probeEFormAgent() {
    const baseUrl = dom.agentBaseUrlInput.value.trim() || DEFAULTS.agentBaseUrl;
    const paths = parseProbePaths(dom.agentPathsInput.value);

    dom.probeAgentButton.disabled = true;
    dom.probeAgentButton.textContent = "Probing...";
    dom.agentProbeResults.innerHTML = "";

    const results = await Promise.all(paths.map((path) => probeSingleEndpoint(baseUrl, path)));
    renderProbeResults(results);

    const successLike = results.some((result) => result.variant === "reachable" || result.variant === "cors" || result.variant === "status");
    addTimelineEntry(successLike ? "EFormAgent probe success" : "EFormAgent probe failure", successLike ? `Probe completed against ${baseUrl}. At least one path looked reachable or CORS-blocked.` : `Probe completed against ${baseUrl}. No path looked reachable.`, successLike ? "success" : "warn");

    dom.probeAgentButton.disabled = false;
    dom.probeAgentButton.textContent = "Probe EFormAgent";
  }

  // A browser probe cannot prove business usage by itself. First try a normal
  // CORS request. If that fails, try no-cors to separate likely CORS blocking
  // from total network failure.
  async function probeSingleEndpoint(baseUrl, rawPath) {
    let probeUrl = "";

    try {
      probeUrl = buildProbeUrl(baseUrl, rawPath);
    } catch (error) {
      return { url: `${baseUrl} ${rawPath}`.trim(), variant: "unreachable", label: "unreachable", detail: `Invalid URL: ${error.message}`, tone: "probe-error" };
    }

    try {
      const response = await timedFetch(probeUrl, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        headers: { Accept: "application/json, text/plain, */*" }
      });

      if (response.ok) {
        return { url: probeUrl, variant: "reachable", label: "reachable", detail: `HTTP ${response.status} ${response.statusText || "OK"}`, tone: "probe-success" };
      }

      return { url: probeUrl, variant: "status", label: `responded with status code ${response.status}`, detail: `HTTP ${response.status} ${response.statusText || "Response received"}`, tone: "probe-warn" };
    } catch (error) {
      if (error.name === "AbortError") {
        return { url: probeUrl, variant: "unreachable", label: "unreachable", detail: "Timed out after 5 seconds.", tone: "probe-error" };
      }

      const opaqueReachable = await tryOpaqueFetch(probeUrl);
      if (opaqueReachable) {
        return { url: probeUrl, variant: "cors", label: "blocked by CORS", detail: "The service may exist, but the browser would not expose the response to JavaScript.", tone: "probe-warn" };
      }

      if (isProbablyLocalhost(probeUrl)) {
        return { url: probeUrl, variant: "unreachable", label: "unreachable", detail: error.message || "Failed to fetch.", tone: "probe-error" };
      }

      return { url: probeUrl, variant: "network", label: "network error", detail: error.message || "Failed to fetch.", tone: "probe-error" };
    }
  }

  async function tryOpaqueFetch(url) {
    try {
      const response = await timedFetch(url, { method: "GET", mode: "no-cors", cache: "no-store" });
      return Boolean(response && response.type === "opaque");
    } catch (_error) {
      return false;
    }
  }

  async function timedFetch(url, options) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 5000);
    try {
      return await fetch(url, { ...options, signal: controller.signal });
    } finally {
      window.clearTimeout(timeoutId);
    }
  }

  function renderProbeResults(results) {
    dom.agentProbeResults.innerHTML = "";
    if (!results.length) {
      const empty = document.createElement("li");
      empty.className = "probe-empty";
      empty.textContent = "No probe paths were provided.";
      dom.agentProbeResults.appendChild(empty);
      return;
    }

    results.forEach((result) => {
      const item = document.createElement("li");
      const top = document.createElement("div");
      top.className = "probe-top";

      const urlStrong = document.createElement("strong");
      urlStrong.textContent = result.url;

      const badge = document.createElement("span");
      badge.className = `probe-badge ${result.tone}`;
      badge.textContent = result.label;

      const detail = document.createElement("p");
      detail.className = "support-copy";
      detail.textContent = result.detail;

      top.appendChild(urlStrong);
      top.appendChild(badge);
      item.appendChild(top);
      item.appendChild(detail);
      dom.agentProbeResults.appendChild(item);
    });
  }

  function clearCardSnapshot() {
    state.displayedCard = createEmptyCardSnapshot();
    state.lastPhotoSrc = "";
    renderCardSnapshot();
    renderCurrentState(STATES.WAITING, "Card snapshot cleared. Waiting for the next event.");
    updateSourceLabels();
    addTimelineEntry("snapshot cleared", "Latest card snapshot was cleared from the UI.", "info");
  }

  function clearTimeline() {
    dom.timelineList.innerHTML = "";
    const empty = document.createElement("li");
    empty.className = "timeline-empty";
    empty.textContent = "No events yet.";
    dom.timelineList.appendChild(empty);
  }

  function renderBrokerState(brokerState, message) {
    state.brokerState = brokerState;
    dom.brokerStateBadge.className = `badge ${BROKER_CLASS_MAP[brokerState] || BROKER_CLASS_MAP.disconnected}`;
    dom.brokerStateBadge.textContent = capitalize(brokerState);
    dom.brokerStatusText.textContent = message;
  }

  function renderCurrentState(nextState, message) {
    state.currentStatus = nextState;
    dom.currentStatusBadge.className = `badge ${STATUS_CLASS_MAP[nextState] || STATUS_CLASS_MAP.UNKNOWN_EVENT}`;
    dom.currentStatusBadge.textContent = nextState;
    dom.currentStatusText.textContent = message;
  }

  function renderCardSnapshot() {
    const snapshot = state.displayedCard;
    dom.cidValue.textContent = formatField(snapshot.cid);
    dom.firstNameValue.textContent = formatField(snapshot.firstName);
    dom.lastNameValue.textContent = formatField(snapshot.lastName);
    dom.fullNameValue.textContent = formatField(snapshot.fullName);
    dom.thaiNameValue.textContent = formatField(snapshot.thaiName);
    dom.englishNameValue.textContent = formatField(snapshot.englishName);
    dom.birthDateValue.textContent = formatDateField(snapshot.birthDate);
    dom.genderValue.textContent = formatGenderField(snapshot.gender);
    dom.issueDateValue.textContent = formatDateField(snapshot.issueDate);
    dom.expireDateValue.textContent = formatDateField(snapshot.expireDate);
    dom.issuerValue.textContent = formatField(snapshot.issuer);
    dom.addressValue.textContent = formatField(snapshot.address);

    if (state.lastPhotoSrc) {
      dom.cardPhoto.hidden = false;
      dom.cardPhoto.src = state.lastPhotoSrc;
      dom.photoStatus.textContent = "Photo/image payload detected.";
    } else {
      dom.cardPhoto.hidden = true;
      dom.cardPhoto.removeAttribute("src");
      dom.photoStatus.textContent = "No image payload detected.";
    }
  }

  function renderRawPayload(text) {
    dom.rawPayloadOutput.textContent = truncateText(text, DEFAULTS.debugLimit);
  }

  function updateLastUpdated(timestamp) {
    dom.lastUpdated.textContent = timestamp || "-";
  }

  function updateSourceLabels() {
    const sourceText = formatSource(state.lastSource);
    dom.dataSourceLabel.textContent = sourceText;
    dom.manualStatusLine.textContent = `Displayed card data source: ${sourceText.toLowerCase()}.`;
  }

  function addTimelineEntry(title, detail, tone) {
    const empty = dom.timelineList.querySelector(".timeline-empty");
    if (empty) {
      empty.remove();
    }

    const item = document.createElement("li");
    item.className = "timeline-entry";

    const heading = document.createElement("strong");
    heading.textContent = title;

    const text = document.createElement("span");
    text.textContent = detail;

    const meta = document.createElement("div");
    meta.className = "timeline-meta";

    const badge = document.createElement("span");
    badge.className = `timeline-tag timeline-tag-${tone}`;
    badge.textContent = tone;

    const timestamp = document.createElement("span");
    timestamp.textContent = formatTimestamp(new Date().toISOString());

    meta.appendChild(badge);
    meta.appendChild(timestamp);
    item.appendChild(heading);
    item.appendChild(text);
    item.appendChild(meta);

    dom.timelineList.prepend(item);

    while (dom.timelineList.children.length > DEFAULTS.maxTimelineEntries) {
      dom.timelineList.removeChild(dom.timelineList.lastElementChild);
    }
  }
  function parseProbePaths(rawText) {
    const values = String(rawText || "").split(/[\n,]/).map((value) => value.trim()).filter(Boolean);
    return values.length ? values : ["/"];
  }

  function buildProbeUrl(baseUrl, path) {
    const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
    const normalizedPath = path === "/" ? "" : path.replace(/^\/+/, "");
    return new URL(normalizedPath, normalizedBase).toString();
  }

  function setMockButtonsEnabled(enabled) {
    dom.mockEnteredButton.disabled = !enabled;
    dom.mockDataButton.disabled = !enabled;
    dom.mockRemovedButton.disabled = !enabled;
  }

  function createEmptyCardSnapshot() {
    return {
      cid: "",
      firstName: "",
      lastName: "",
      fullName: "",
      thaiName: "",
      englishName: "",
      birthDate: "",
      gender: "",
      issueDate: "",
      expireDate: "",
      issuer: "",
      address: ""
    };
  }

  function deriveNames(firstName, lastName, fullName) {
    if (firstName || lastName) {
      return { firstName, lastName, fullName: [firstName, lastName].filter(Boolean).join(" ").trim() };
    }

    const cleanedFullName = cleanFieldValue(fullName);
    if (!cleanedFullName) {
      return { firstName: "", lastName: "", fullName: "" };
    }

    const tokens = cleanedFullName.split(" ").filter(Boolean);
    if (!tokens.length) {
      return { firstName: "", lastName: "", fullName: cleanedFullName };
    }

    let startIndex = 0;
    const firstToken = tokens[0].toLowerCase();
    if (NAME_TITLES.has(tokens[0]) || NAME_TITLES.has(firstToken)) {
      startIndex = 1;
    }

    const usableTokens = tokens.slice(startIndex);
    return {
      firstName: usableTokens[0] || tokens[0] || "",
      lastName: usableTokens.slice(1).join(" ") || "",
      fullName: cleanedFullName
    };
  }

  function hasMeaningfulCardData(fields) {
    return Boolean(fields.cid || fields.fullName || fields.thaiName || fields.englishName || fields.birthDate || fields.address || fields.issueDate || fields.expireDate);
  }

  function buildImageSource(value) {
    const cleaned = cleanFieldValue(value).replace(/\s+/g, "");
    if (!cleaned || cleaned.length < 120) {
      return "";
    }
    if (cleaned.startsWith("data:image/")) {
      return cleaned;
    }
    if (/^[A-Za-z0-9+/=]+$/.test(cleaned)) {
      return `data:image/jpeg;base64,${cleaned}`;
    }
    return "";
  }

  function buildDebugText(rawText, parsed, metadata) {
    const parts = [];
    if (metadata.topic) {
      parts.push(`Topic: ${metadata.topic}`);
    }
    if (parsed && (isPlainObject(parsed) || Array.isArray(parsed))) {
      parts.push(safeStringify(parsed, 2));
    } else if (rawText) {
      parts.push(String(rawText));
    } else {
      parts.push("No payload received yet.");
    }
    return parts.join("\n\n");
  }

  function looksLikeJson(value) {
    return value.startsWith("{") || value.startsWith("[");
  }

  function isPlainObject(value) {
    return Object.prototype.toString.call(value) === "[object Object]";
  }

  function isScalar(value) {
    return ["string", "number", "boolean"].includes(typeof value);
  }

  function isProbablyLocalhost(value) {
    try {
      const hostname = new URL(value).hostname;
      return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
    } catch (_error) {
      return false;
    }
  }

  function normalizeKey(key) {
    return String(key || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  }

  function cleanFieldValue(value) {
    if (value === null || value === undefined) {
      return "";
    }
    if (Array.isArray(value)) {
      if (value.every((entry) => Number.isFinite(entry))) {
        return value.map((entry) => String.fromCharCode(entry)).join("").trim();
      }
      return value.map(cleanFieldValue).join(" ").replace(/\s+/g, " ").trim();
    }
    if (typeof value === "object") {
      return safeStringify(value);
    }
    return String(value).replace(/#+/g, " ").replace(/\s+/g, " ").trim();
  }

  function safeStringify(value, spacing = 2) {
    try {
      return JSON.stringify(value, null, spacing);
    } catch (_error) {
      return String(value);
    }
  }

  function formatField(value) {
    return value || "-";
  }

  function formatGenderField(value) {
    return GENDER_MAP[value] || formatField(value);
  }

  function formatDateField(value) {
    if (!value) {
      return "-";
    }
    const cleaned = String(value).trim();
    if (/^\d{8}$/.test(cleaned)) {
      return `${cleaned.slice(0, 4)}-${cleaned.slice(4, 6)}-${cleaned.slice(6, 8)}`;
    }
    return cleaned;
  }

  function formatTimestamp(value) {
    if (!value) {
      return new Date().toLocaleString();
    }

    if (typeof value === "number") {
      const normalized = String(value).length === 10 ? value * 1000 : value;
      return new Date(normalized).toLocaleString();
    }

    if (/^\d+$/.test(String(value))) {
      const numeric = Number(value);
      const normalized = String(value).length === 10 ? numeric * 1000 : numeric;
      const numericDate = new Date(normalized);
      if (!Number.isNaN(numericDate.getTime())) {
        return numericDate.toLocaleString();
      }
    }

    const parsedDate = new Date(value);
    if (!Number.isNaN(parsedDate.getTime())) {
      return parsedDate.toLocaleString();
    }

    return String(value);
  }

  function formatSource(source) {
    switch (source) {
      case "mqtt":
        return "Live MQTT";
      case "manual":
        return "Manual input / testing";
      case "mock":
        return "Mock test mode";
      default:
        return "No payload yet";
    }
  }

  function capitalize(value) {
    return String(value).charAt(0).toUpperCase() + String(value).slice(1);
  }

  function truncateText(text, limit) {
    const value = String(text || "");
    if (value.length <= limit) {
      return value;
    }
    return `${value.slice(0, limit)}\n\n[debug output truncated]`;
  }
})();
