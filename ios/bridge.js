// File selection must start synchronously inside the WebKit user gesture.
(() => {
  const files = new Map();
  function pick(image) {
    return new Promise(resolve => {
      const input = document.createElement("input");
      input.type = "file";
      if (image) input.accept = "image/*";
      input.onchange = () => resolve(input.files[0]);
      input.oncancel = () => resolve(null);
      input.click();
    });
  }
  async function encode(file) {
    if (!file.size || file.size > 8388608) throw Error("Выберите непустой файл до 8 МиБ.");
    const reader = new FileReader();
    return new Promise((resolve,reject) => {
      reader.onload = () => resolve(reader.result.split(",")[1]);
      reader.onerror = () => reject(Error("Не удалось открыть файл"));
      reader.readAsDataURL(file);
    });
  }
  async function invoke(name, {action = name, data = {}} = {}) {
    if (action === "pickChat") {
      const file = await pick(data.image);
      if (!file) return {};
      if (!file.size || file.size > 8388608) throw Error("Выберите непустой файл до 8 МиБ.");
      const id = messageId();
      files.set(id,file);
      return {id,name:file.name};
    }
    if (action === "discardChat") {
      if (data.id) files.delete(data.id); else files.clear();
      return {};
    }
    if (action === "scanServer") {
      const image = await pick(true);
      if (!image) return {cancelled:true};
      data = {image:await encode(image)};
    }
    if (action === "post" && data.pickedId) {
      const file = files.get(data.pickedId);
      if (!file) throw Error("Выберите файл заново");
      const body = JSON.parse(data.body);
      delete body.pickedId;
      body.file = {name:file.name,bytes:await encode(file)};
      data = {...data,body:JSON.stringify(body)};
    }
    return window.webkit.messageHandlers.pim.postMessage({action,data});
  }
  window.__TAURI__ = {core:{invoke}};
})();
