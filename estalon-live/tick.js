// A steady clock that keeps going when the tab is in the background.
setInterval(() => postMessage(0), 1000 / 30);
