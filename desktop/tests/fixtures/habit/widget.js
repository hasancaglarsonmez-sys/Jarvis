(function () {
  var timer = null;
  function today() { var d = new Date(); return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
  Jarvis.register({
    mount: function (root, api) {
      var habits = api.storage.get("habits", []);
      root.innerHTML = '<div class="jx-box"><div class="jx-h">ALIŞKANLIKLAR</div><ul class="jx-list"></ul>' +
        '<form class="jx-add"><input class="jx-in" placeholder="Yeni alışkanlık" aria-label="Yeni alışkanlık"><button aria-label="Ekle">+</button></form></div>';
      var list = root.querySelector(".jx-list");
      function save() { api.storage.set("habits", habits); }
      function draw() {
        list.innerHTML = "";
        habits.forEach(function (h, i) {
          var done = h.days.indexOf(today()) >= 0;
          var li = document.createElement("li");
          li.className = "jx-item" + (done ? " jx-done" : "");
          li.innerHTML = '<button class="jx-tick" aria-label="İşaretle">' + (done ? "✓" : "") + '</button><span class="jx-name"></span><span class="jx-streak">' + h.days.length + "</span>";
          li.querySelector(".jx-name").textContent = h.name;
          li.querySelector(".jx-tick").onclick = function () {
            if (done) h.days = h.days.filter(function (d) { return d !== today(); });
            else { h.days.push(today()); api.say(h.name + " tamamlandı, seri: " + h.days.length); }
            save(); draw();
          };
          list.appendChild(li);
        });
      }
      root.querySelector(".jx-add").onsubmit = function (e) {
        e.preventDefault();
        var inp = root.querySelector(".jx-in"), v = inp.value.trim();
        if (!v) return;
        habits.push({ name: v, days: [] }); inp.value = ""; save(); draw();
      };
      draw();
      timer = setInterval(draw, 60000);
    },
    unmount: function () { clearInterval(timer); }
  });
})();
