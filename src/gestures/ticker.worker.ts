// El navegador ralentiza los temporizadores de una ventana oculta, pero no los de un worker.
setInterval(() => postMessage(null), 10);
