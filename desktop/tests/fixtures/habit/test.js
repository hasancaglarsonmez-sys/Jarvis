JarvisTest.add("başlık görünür", async (t) => { t.assert(t.$(".jx-h").textContent.includes("ALIŞKANLIK")); });
JarvisTest.add("başta liste boş", async (t) => { t.equal(t.$$(".jx-item").length, 0); });
JarvisTest.add("alışkanlık eklenir", async (t) => {
  await t.type(".jx-in", "Su iç"); t.$(".jx-add").requestSubmit(); await t.wait(10);
  t.equal(t.$$(".jx-item").length, 1); t.equal(t.$(".jx-name").textContent, "Su iç");
});
JarvisTest.add("boş ad eklenmez", async (t) => { t.$(".jx-add").requestSubmit(); await t.wait(10); t.equal(t.$$(".jx-item").length, 0); });
JarvisTest.add("işaretleyince seri artar ve söylenir", async (t) => {
  await t.type(".jx-in", "Kitap oku"); t.$(".jx-add").requestSubmit(); await t.wait(10);
  await t.click(".jx-tick");
  t.equal(t.$(".jx-streak").textContent, "1"); t.assert(t.said[0].includes("Kitap oku"));
});
JarvisTest.add("veri yeniden bağlamada korunur", async (t) => {
  await t.type(".jx-in", "Spor"); t.$(".jx-add").requestSubmit(); await t.wait(10);
  await t.remount(); t.equal(t.$(".jx-name").textContent, "Spor");
});
JarvisTest.add("ikinci tık işareti geri alır", async (t) => {
  await t.type(".jx-in", "Yürü"); t.$(".jx-add").requestSubmit(); await t.wait(10);
  await t.click(".jx-tick"); await t.click(".jx-tick");
  t.equal(t.$(".jx-streak").textContent, "0");
});
