// src/content/index.ts
import { applyDefaultLogLevels } from "./default";
import { App } from "@content/utils/services/Manager/StateManager"

applyDefaultLogLevels();
const APP = new App();

chrome.runtime.onMessage.addListener(
  function(request, sender, sendResponse){
    const type = typeof request === "string" ? request : request?.type;
    const payload = typeof request === "string" ? undefined : request?.payload;

    console.log(`Chrome.runtime.onMessage: ${type}`)
    if (type === "START"){
      APP.start(payload);
      return true;
    }
    if (type === "STOP"){
      APP.stop()
      location.reload();
    }
  }
);
