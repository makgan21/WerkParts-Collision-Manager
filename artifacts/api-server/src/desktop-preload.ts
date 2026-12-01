import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("hardwarePitDesktop", {
  getAvailableUpdate: () => ipcRenderer.invoke("hardware-pit:update:available"),
  downloadUpdate: () => ipcRenderer.invoke("hardware-pit:update:download"),
});
