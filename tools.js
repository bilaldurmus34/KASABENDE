/* KASA BENDE - Ek Muhasebe & Vergi Hesaplama Araçları */
window.KasaTools = {
  calcKDV(tutar, oran = 20, dahilMi = false) {
    const val = Number(tutar) || 0;
    const r = Number(oran) / 100;
    if (dahilMi) {
      const matrah = val / (1 + r);
      return { matrah, kdv: val - matrah, toplam: val };
    }
    const kdv = val * r;
    return { matrah: val, kdv, toplam: val + kdv };
  },

  formatIBAN(raw) {
    return String(raw || "")
      .replace(/[^a-zA-Z0-9]/g, "")
      .toUpperCase()
      .replace(/(.{4})/g, "$1 ")
      .trim();
  }
};
