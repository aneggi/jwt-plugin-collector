const extApi = typeof browser !== "undefined" ? browser : chrome;
const usesPromiseApi = typeof browser !== "undefined";

function getLocal(defaults) {
  if (usesPromiseApi) {
    return extApi.storage.local.get(defaults);
  }

  return new Promise((resolve) => {
    extApi.storage.local.get(defaults, resolve);
  });
}

function setLocal(data) {
  if (usesPromiseApi) {
    return extApi.storage.local.set(data);
  }

  return new Promise((resolve) => {
    extApi.storage.local.set(data, resolve);
  });
}

function downloadFile(downloadOptions) {
  if (usesPromiseApi) {
    return extApi.downloads.download(downloadOptions);
  }

  return new Promise((resolve, reject) => {
    extApi.downloads.download(downloadOptions, (downloadId) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      resolve(downloadId);
    });
  });
}

function getHostname(url) {
  try {
    return new URL(url).hostname;
  } catch (_error) {
    return "unknown";
  }
}

const TOKEN_HEADER_CANDIDATES = new Set([
  "authorization",
  "x-access-token",
  "x-auth-token",
  "auth-token",
  "authentication",
  "id-token",
  "jwt",
  "jwt-token"
]);

const TOKEN_QUERY_PARAM_CANDIDATES = new Set([
  "token",
  "access_token",
  "id_token",
  "jwt",
  "auth_token",
  "authorization"
]);

function normalizeToken(rawValue) {
  if (!rawValue) {
    return "";
  }

  return rawValue.trim().replace(/^['"]|['"]$/g, "");
}

function isLikelyJwt(rawValue) {
  const value = normalizeToken(rawValue);
  const parts = value.split(".");

  return (
    parts.length === 3 &&
    parts.every((part) => part.length > 0 && /^[A-Za-z0-9_-]+$/.test(part))
  );
}

function extractFromAuthorization(headerValue) {
  if (!headerValue) {
    return [];
  }

  const value = headerValue.trim();
  const tokens = [];
  const bearerMatch = value.match(/^Bearer\s+(.+)$/i);

  if (bearerMatch) {
    const token = normalizeToken(bearerMatch[1]);
    if (isLikelyJwt(token)) {
      tokens.push(token);
    }
    return tokens;
  }

  const schemeMatch = value.match(/^[A-Za-z]+\s+(.+)$/);
  if (schemeMatch) {
    const token = normalizeToken(schemeMatch[1]);
    if (isLikelyJwt(token)) {
      tokens.push(token);
    }
    return tokens;
  }

  const token = normalizeToken(value);
  if (isLikelyJwt(token)) {
    tokens.push(token);
  }

  return tokens;
}

function extractFromCookieHeader(headerValue) {
  if (!headerValue) {
    return [];
  }

  const tokens = [];

  for (const cookieItem of headerValue.split(";")) {
    const separatorIndex = cookieItem.indexOf("=");
    if (separatorIndex < 0) {
      continue;
    }

    const cookieName = cookieItem.slice(0, separatorIndex).trim();
    const cookieValue = cookieItem.slice(separatorIndex + 1).trim();

    if (!/(token|jwt|auth)/i.test(cookieName)) {
      continue;
    }

    const token = normalizeToken(cookieValue);
    if (isLikelyJwt(token)) {
      tokens.push(token);
    }
  }

  return tokens;
}

function extractFromRequestHeaders(requestHeaders) {
  if (!Array.isArray(requestHeaders)) {
    return [];
  }

  const tokens = [];

  for (const header of requestHeaders) {
    const headerName = (header.name || "").toLowerCase();
    const headerValue = header.value || "";

    if (headerName === "cookie") {
      tokens.push(...extractFromCookieHeader(headerValue));
      continue;
    }

    if (!TOKEN_HEADER_CANDIDATES.has(headerName)) {
      continue;
    }

    if (headerName === "authorization") {
      tokens.push(...extractFromAuthorization(headerValue));
      continue;
    }

    const token = normalizeToken(headerValue);
    if (isLikelyJwt(token)) {
      tokens.push(token);
    }
  }

  return tokens;
}

function extractFromUrlQuery(url) {
  try {
    const parsedUrl = new URL(url);
    const tokens = [];

    for (const [paramName, paramValue] of parsedUrl.searchParams.entries()) {
      if (!TOKEN_QUERY_PARAM_CANDIDATES.has(paramName.toLowerCase())) {
        continue;
      }

      const token = normalizeToken(paramValue);
      if (isLikelyJwt(token)) {
        tokens.push(token);
      }
    }

    return tokens;
  } catch (_error) {
    return [];
  }
}

function collectTokens(details) {
  const uniqueTokens = new Set();
  const headerTokens = extractFromRequestHeaders(details.requestHeaders);
  const queryTokens = extractFromUrlQuery(details.url);

  for (const token of headerTokens) {
    uniqueTokens.add(token);
  }

  for (const token of queryTokens) {
    uniqueTokens.add(token);
  }

  return Array.from(uniqueTokens);
}

async function processToken(token, url) {
  const timestamp = new Date().toISOString();
  const domain = getHostname(url);
  const data = await getLocal({ jwtCollection: [] });
  const collection = data.jwtCollection || [];

  if (collection.some((item) => item.token === token)) {
    return;
  }

  collection.push({
    token,
    domain,
    capturedAt: timestamp
  });

  await setLocal({ jwtCollection: collection });
  console.log(`Token salvato per ${domain}. Totale: ${collection.length}`);
}

async function exportCollection() {
  const data = await getLocal({ jwtCollection: [] });
  const collection = data.jwtCollection || [];
  const filename = `jwt_collection_${Date.now()}.json`;
  const jsonPayload = JSON.stringify(collection, null, 2);
  const blob = new Blob([jsonPayload], { type: "application/json" });
  const objectUrl = URL.createObjectURL(blob);

  try {
    let downloadId;
    try {
      downloadId = await downloadFile({
        url: objectUrl,
        filename,
        saveAs: true
      });
    } catch (saveAsError) {
      // Fallback: retry without save dialog.
      try {
        downloadId = await downloadFile({
          url: objectUrl,
          filename,
          saveAs: false
        });
      } catch (silentError) {
        throw new Error(
          `saveAs=true failed: ${saveAsError.message}; saveAs=false failed: ${silentError.message}`
        );
      }
    }

    return {
      count: collection.length,
      downloadId
    };
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
  }
}

extApi.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.type !== "EXPORT_JWT_COLLECTION") {
    return undefined;
  }

  const task = exportCollection()
    .then((result) => ({ ok: true, ...result }))
    .catch((error) => {
      console.error("Errore durante export JWT:", error);
      return {
        ok: false,
        error: error && error.message ? error.message : String(error)
      };
    });

  if (usesPromiseApi) {
    return task;
  }

  task.then(sendResponse);
  return true;
});

try {
  extApi.webRequest.onBeforeSendHeaders.addListener(
    (details) => {
      for (const token of collectTokens(details)) {
        processToken(token, details.url).catch((error) => {
          console.error("Errore durante il salvataggio JWT:", error);
        });
      }
    },
    { urls: ["<all_urls>"] },
    ["requestHeaders"]
  );
} catch (error) {
  console.error("Errore registrazione webRequest listener:", error);
}
