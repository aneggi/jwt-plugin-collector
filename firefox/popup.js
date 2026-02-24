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

function sendMessage(message) {
  if (usesPromiseApi) {
    return extApi.runtime.sendMessage(message);
  }

  return new Promise((resolve, reject) => {
    extApi.runtime.sendMessage(message, (response) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }

      resolve(response);
    });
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

async function updateCount() {
  const data = await getLocal({ jwtCollection: [] });
  const countElement = document.getElementById("count");
  countElement.textContent = `Token raccolti: ${(data.jwtCollection || []).length}`;
}

async function exportFromPopup() {
  const data = await getLocal({ jwtCollection: [] });
  const collection = data.jwtCollection || [];
  const filename = `jwt_collection_${Date.now()}.json`;
  const jsonPayload = JSON.stringify(collection, null, 2);
  const blob = new Blob([jsonPayload], { type: "application/json" });
  const objectUrl = URL.createObjectURL(blob);

  try {
    await downloadFile({
      url: objectUrl,
      filename,
      saveAs: true
    });
  } finally {
    // Keep object URL alive long enough for save dialog interaction.
    setTimeout(() => URL.revokeObjectURL(objectUrl), 600000);
  }

  return collection.length;
}

async function handleDownload() {
  const button = document.getElementById("downloadBtn");
  const statusElement = document.getElementById("status");
  statusElement.textContent = "";
  button.disabled = true;

  try {
    const response = await sendMessage({
      type: "EXPORT_JWT_COLLECTION"
    });

    if (!response || !response.ok) {
      throw new Error((response && response.error) || "Errore sconosciuto");
    }

    statusElement.textContent = `Download avviato (${response.count} token).`;
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    const missingReceiver = /Could not establish connection|Receiving end does not exist|message port closed/i.test(message);

    if (missingReceiver) {
      try {
        const count = await exportFromPopup();
        statusElement.textContent = `Download avviato (${count} token, fallback).`;
      } catch (fallbackError) {
        const fallbackMessage = fallbackError && fallbackError.message
          ? fallbackError.message
          : String(fallbackError);
        console.error("Errore fallback download popup:", fallbackError);
        statusElement.textContent = `Download fallito: ${fallbackMessage}`;
      }
    } else {
      console.error("Errore durante il download:", error);
      statusElement.textContent = `Download fallito: ${message}`;
    }
  } finally {
    button.disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  updateCount().catch((error) => {
    console.error("Errore caricamento conteggio:", error);
  });

  const button = document.getElementById("downloadBtn");
  button.addEventListener("click", () => {
    handleDownload().catch((error) => {
      console.error("Errore export JWT:", error);
    });
  });
});
