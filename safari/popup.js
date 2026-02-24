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

function downloadJson(filename, payload) {
  const blob = new Blob([payload], { type: "application/json" });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  setTimeout(() => URL.revokeObjectURL(objectUrl), 600000);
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
  const payload = JSON.stringify(collection, null, 2);
  downloadJson(filename, payload);
  return collection.length;
}

async function handleDownload() {
  const button = document.getElementById("downloadBtn");
  const statusElement = document.getElementById("status");
  statusElement.textContent = "";
  button.disabled = true;

  try {
    const count = await exportFromPopup();
    statusElement.textContent = `Download avviato (${count} token).`;
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    statusElement.textContent = `Download fallito: ${message}`;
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
