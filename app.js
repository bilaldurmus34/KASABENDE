/* KASA BENDE - PWA Ana Uygulama Kontrolcüsü */
let deferredInstallPrompt = null;

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

window.installKasaBendeApp = async function () {
  if (!deferredInstallPrompt) {
    alert("Uygulama zaten yüklü veya tarayıcı menüsünden 'Ana Ekrana Ekle' seçilebilir.");
    return;
  }
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
};
