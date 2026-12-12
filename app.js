"use strict";

(function () {
  var STORAGE_KEY = "weekly-grocery-plan-v1";
  var DAYS = [
    { value: "mon", label: "Monday" },
    { value: "tue", label: "Tuesday" },
    { value: "wed", label: "Wednesday" },
    { value: "thu", label: "Thursday" },
    { value: "fri", label: "Friday" },
    { value: "sat", label: "Saturday" },
    { value: "sun", label: "Sunday" },
    { value: "unassigned", label: "Unassigned" }
  ];

  function makeId(prefix) {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return prefix + "-" + window.crypto.randomUUID();
    }
    return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  }

  function seedItem(name, qty, tentative) {
    return { id: makeId("item"), name: name, qty: qty || "", tentative: !!tentative, done: false };
  }
  function seedDish(name, tentative) {
    return { id: makeId("dish"), name: name, day: "unassigned", tentative: !!tentative, done: false };
  }

  function seedState() {
    return {
      weekLabel: "This week",
      stores: {
        regular: [
          seedItem("Milk", "3"),
          seedItem("Sourdough Bread", "1"),
          seedItem("Avocado", "1 bag"),
          seedItem("Butter", ""),
          seedItem("Wheat bread", ""),
          seedItem("Watermelon", "1"),
          seedItem("Blackberry", "1"),
          seedItem("Grapes", ""),
          seedItem("Tameta", "1 box"),
          seedItem("Cherry tomato", ""),
          seedItem("Paneer", "")
        ],
        patel: [
          seedItem("Ghee", "1"),
          seedItem("Bournvita", "1"),
          seedItem("Ketchup", "1"),
          seedItem("Salt", "1"),
          seedItem("Toor daal", "4 lb"),
          seedItem("Khada masala", ""),
          seedItem("Adu marcha", ""),
          seedItem("Peanuts", "2 lb"),
          seedItem("Chole", "4 lb"),
          seedItem("Rajma", "2 lb"),
          seedItem("Mag", "2 lb"),
          seedItem("Mix daal", "2 lb"),
          seedItem("Maggi", "2 pack"),
          seedItem("Cheese", "", true),
          seedItem("Nasto biscuit Parle-G", ""),
          seedItem("Bhakharwadi and tameta", ""),
          seedItem("Gathiya and masala puri", ""),
          seedItem("Tindoda frozen", ""),
          seedItem("Bhinda", ""),
          seedItem("Kaju", ""),
          seedItem("Dudhi", ""),
          seedItem("Maavo", "")
        ]
      },
      dishes: [
        seedDish("Daal bhaat"),
        seedDish("Dal makhani"),
        seedDish("Besan na pudla", true),
        seedDish("Mix veg shaak"),
        seedDish("Noodles"),
        seedDish("Dal bati"),
        seedDish("Idli sambhar"),
        seedDish("Frankie"),
        seedDish("Dudhi no halvo")
      ]
    };
  }

  function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
  }
  function cleanItem(raw) {
    if (!isPlainObject(raw) || typeof raw.name !== "string") return null;
    return {
      id: typeof raw.id === "string" && raw.id ? raw.id : makeId("item"),
      name: raw.name,
      qty: typeof raw.qty === "string" ? raw.qty : "",
      tentative: !!raw.tentative,
      done: !!raw.done
    };
  }
  function cleanDish(raw) {
    if (!isPlainObject(raw) || typeof raw.name !== "string") return null;
    var validDay = DAYS.some(function (d) { return d.value === raw.day; });
    return {
      id: typeof raw.id === "string" && raw.id ? raw.id : makeId("dish"),
      name: raw.name,
      day: validDay ? raw.day : "unassigned",
      tentative: !!raw.tentative,
      done: !!raw.done
    };
  }
  function normalize(raw) {
    if (!isPlainObject(raw) || Object.keys(raw).length === 0) return null;
    var stores = isPlainObject(raw.stores) ? raw.stores : {};
    function cleanList(list, cleaner) {
      return Array.isArray(list) ? list.map(cleaner).filter(Boolean) : [];
    }
    return {
      weekLabel: typeof raw.weekLabel === "string" && raw.weekLabel ? raw.weekLabel : "This week",
      stores: {
        regular: cleanList(stores.regular, cleanItem),
        patel: cleanList(stores.patel, cleanItem)
      },
      dishes: cleanList(raw.dishes, cleanDish)
    };
  }

  var config = window.APP_CONFIG || {};
  var supabaseUrl = typeof config.SUPABASE_URL === "string" ? config.SUPABASE_URL.replace(/\/+$/, "") : "";
  var supabaseKey = typeof config.SUPABASE_ANON_KEY === "string" ? config.SUPABASE_ANON_KEY : "";
  var configured = !!supabaseUrl && !!supabaseKey &&
    supabaseUrl !== "REPLACE_ME" && supabaseKey !== "REPLACE_ME";

  var state = seedState();
  var connected = false;
  var dirty = false;
  var saveTimer = null;
  var saveInFlight = false;
  var lastRemoteJson = "";
  var lastEditAt = 0;
  var searchQuery = "";

  var els = {
    weekLabel: document.getElementById("weekLabel"),
    banner: document.getElementById("syncBanner"),
    syncTitle: document.getElementById("syncTitle"),
    syncDetail: document.getElementById("syncDetail"),
    search: document.getElementById("searchInput"),
    copyBtn: document.getElementById("copyListBtn"),
    copyStatus: document.getElementById("copyStatus"),
    clearCheckedBtn: document.getElementById("clearCheckedBtn"),
    regularCount: document.getElementById("regularCount"),
    patelCount: document.getElementById("patelCount"),
    dishCount: document.getElementById("dishCount"),
    regularPill: document.getElementById("regularPill"),
    patelPill: document.getElementById("patelPill"),
    regularList: document.getElementById("regularList"),
    patelList: document.getElementById("patelList"),
    noRegular: document.getElementById("noRegular"),
    noPatel: document.getElementById("noPatel"),
    dishBoard: document.getElementById("dishBoard"),
    noDishes: document.getElementById("noDishes"),
    addDishForm: document.getElementById("addDishForm"),
    newDishName: document.getElementById("newDishName"),
    newDishDay: document.getElementById("newDishDay"),
    newDishTentative: document.getElementById("newDishTentative")
  };

  function setBanner(kind, title, detail) {
    els.banner.className = "banner " + (kind === "shared" ? "banner-shared" : kind === "error" ? "banner-error" : "banner-local");
    els.syncTitle.textContent = title;
    els.syncDetail.textContent = detail;
  }
  function timeNow() {
    return new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  function showShared(detail) {
    connected = true;
    setBanner("shared", "Shared — everyone with the link can edit", detail || ("Last saved " + timeNow() + "."));
  }
  function showLocal(detail) {
    connected = false;
    setBanner("local", "Local only — not connected", detail || "Changes are saved on this device only.");
  }

  function saveLocal() {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* private mode etc. */ }
  }
  function loadLocal() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? normalize(JSON.parse(raw)) : null;
    } catch (e) { return null; }
  }

  function restUrl() {
    return supabaseUrl + "/rest/v1/weekly_plan_state?id=eq.main&select=data";
  }
  function authHeaders(extra) {
    var headers = {
      "apikey": supabaseKey,
      "Authorization": "Bearer " + supabaseKey
    };
    if (extra) Object.keys(extra).forEach(function (k) { headers[k] = extra[k]; });
    return headers;
  }

  function fetchRemote() {
    return fetch(restUrl(), { headers: authHeaders(), cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("Supabase read failed (" + res.status + ")");
      return res.json();
    }).then(function (rows) {
      if (!Array.isArray(rows) || rows.length === 0) return null;
      return normalize(rows[0] && rows[0].data);
    });
  }

  function pushRemote() {
    var snapshot = JSON.stringify(state);
    return fetch(restUrl(), {
      method: "PATCH",
      headers: authHeaders({ "Content-Type": "application/json", "Prefer": "return=minimal" }),
      body: JSON.stringify({ data: state, updated_at: new Date().toISOString() })
    }).then(function (res) {
      if (!res.ok) throw new Error("Supabase save failed (" + res.status + ")");
      lastRemoteJson = snapshot;
    });
  }

  function scheduleSave() {
    dirty = true;
    lastEditAt = Date.now();
    saveLocal();
    if (!configured) {
      showLocal("Saved on this device at " + timeNow() + ". Add Supabase details in config.js to share edits.");
      dirty = false;
      return;
    }
    setBanner("shared", "Shared — everyone with the link can edit", "Syncing…");
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveNow, 600);
  }

  function saveNow() {
    if (!configured || saveInFlight) return;
    saveInFlight = true;
    pushRemote().then(function () {
      dirty = false;
      showShared("Last saved " + timeNow() + ".");
    }).catch(function () {
      showLocal("Couldn't sync just now — saved on this device at " + timeNow() + ". We'll keep trying.");
      // Retry once shortly; polling also keeps the connection state honest.
      window.setTimeout(function () { if (dirty) scheduleSave(); }, 5000);
    }).then(function () {
      saveInFlight = false;
    });
  }

  function isEditing() {
    var active = document.activeElement;
    var tag = active && active.tagName;
    return dirty || saveInFlight || tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA" ||
      (Date.now() - lastEditAt < 2000);
  }

  function pollRemote() {
    if (!configured || isEditing()) return;
    fetchRemote().then(function (remote) {
      if (!remote) return;
      var remoteJson = JSON.stringify(remote);
      if (!connected) showShared("Up to date as of " + timeNow() + ".");
      if (remoteJson !== JSON.stringify(state) && remoteJson !== lastRemoteJson) {
        state = remote;
        lastRemoteJson = remoteJson;
        saveLocal();
        renderAll();
        showShared("Updated from someone else at " + timeNow() + ".");
      } else {
        lastRemoteJson = remoteJson;
      }
    }).catch(function () {
      if (connected) showLocal("Connection lost — changes are saved on this device until it returns.");
    });
  }

  function matches(text) {
    return !searchQuery || text.toLowerCase().indexOf(searchQuery) !== -1;
  }
  function remaining(items) {
    return items.filter(function (i) { return !i.done; }).length;
  }

  function renderCounts() {
    els.regularCount.textContent = "Regular: " + remaining(state.stores.regular) + " to buy";
    els.patelCount.textContent = "Patel: " + remaining(state.stores.patel) + " to buy";
    els.dishCount.textContent = "Dishes: " + remaining(state.dishes) + " planned";
    els.regularPill.textContent = remaining(state.stores.regular) + " left";
    els.patelPill.textContent = remaining(state.stores.patel) + " left";
  }

  function tentativeChip(item, label) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = "Tentative";
    btn.setAttribute("aria-pressed", item.tentative ? "true" : "false");
    btn.setAttribute("aria-label", "Mark " + label + " tentative");
    btn.addEventListener("click", function () {
      item.tentative = !item.tentative;
      btn.setAttribute("aria-pressed", item.tentative ? "true" : "false");
      scheduleSave();
    });
    return btn;
  }
  function deleteButton(label, onDelete) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "delete-btn";
    btn.textContent = "Delete";
    btn.setAttribute("aria-label", "Delete " + label);
    btn.addEventListener("click", onDelete);
    return btn;
  }

  function renderStore(storeKey, listEl, emptyEl, storeLabel) {
    listEl.textContent = "";
    var visible = state.stores[storeKey].filter(function (item) {
      return matches(item.name + " " + item.qty + " " + storeLabel);
    });
    emptyEl.hidden = visible.length !== 0;

    visible.forEach(function (item) {
      var li = document.createElement("li");
      li.className = "item-row" + (item.done ? " is-done" : "");

      var check = document.createElement("input");
      check.type = "checkbox";
      check.className = "done-check";
      check.checked = item.done;
      check.setAttribute("aria-label", "Mark " + item.name + " bought");
      check.addEventListener("change", function () {
        item.done = check.checked;
        li.classList.toggle("is-done", item.done);
        renderCounts();
        scheduleSave();
      });

      var main = document.createElement("div");
      main.className = "item-main";
      var name = document.createElement("input");
      name.type = "text";
      name.className = "name-input";
      name.value = item.name;
      name.setAttribute("aria-label", storeLabel + " item name");
      name.addEventListener("input", function () { item.name = name.value; scheduleSave(); });

      var qty = document.createElement("input");
      qty.type = "text";
      qty.className = "qty-input";
      qty.value = item.qty;
      qty.placeholder = "Qty / note";
      qty.setAttribute("aria-label", "Quantity or note for " + item.name);
      qty.addEventListener("input", function () { item.qty = qty.value; scheduleSave(); });

      main.appendChild(name);
      main.appendChild(qty);

      var actions = document.createElement("div");
      actions.className = "row-actions";
      actions.appendChild(tentativeChip(item, item.name));
      actions.appendChild(deleteButton(item.name, function () {
        state.stores[storeKey] = state.stores[storeKey].filter(function (i) { return i.id !== item.id; });
        renderAll();
        scheduleSave();
      }));

      li.appendChild(check);
      li.appendChild(main);
      li.appendChild(actions);
      listEl.appendChild(li);
    });
  }

  function dayOptions(select, selected) {
    select.textContent = "";
    DAYS.forEach(function (day) {
      var opt = document.createElement("option");
      opt.value = day.value;
      opt.textContent = day.label;
      opt.selected = day.value === selected;
      select.appendChild(opt);
    });
  }

  function renderDishes() {
    els.dishBoard.textContent = "";
    var anyVisible = false;

    DAYS.forEach(function (day) {
      var dishes = state.dishes.filter(function (dish) {
        return dish.day === day.value && matches(dish.name + " " + day.label);
      });
      if (dishes.length === 0) return;
      anyVisible = true;

      var group = document.createElement("div");
      group.className = "day-group";
      var head = document.createElement("div");
      head.className = "day-head";
      var title = document.createElement("h3");
      title.textContent = day.label;
      var count = document.createElement("span");
      count.textContent = dishes.length + (dishes.length === 1 ? " dish" : " dishes");
      head.appendChild(title);
      head.appendChild(count);
      group.appendChild(head);

      var list = document.createElement("ul");
      list.className = "dish-list";
      dishes.forEach(function (dish) {
        var li = document.createElement("li");
        li.className = "dish-row" + (dish.done ? " is-done" : "");

        var check = document.createElement("input");
        check.type = "checkbox";
        check.className = "done-check";
        check.checked = dish.done;
        check.setAttribute("aria-label", "Mark " + dish.name + " done");
        check.addEventListener("change", function () {
          dish.done = check.checked;
          li.classList.toggle("is-done", dish.done);
          renderCounts();
          scheduleSave();
        });

        var main = document.createElement("div");
        main.className = "dish-main";
        var name = document.createElement("input");
        name.type = "text";
        name.className = "name-input";
        name.value = dish.name;
        name.setAttribute("aria-label", "Dish name");
        name.addEventListener("input", function () { dish.name = name.value; scheduleSave(); });

        var select = document.createElement("select");
        select.className = "day-select";
        select.setAttribute("aria-label", "Day for " + dish.name);
        dayOptions(select, dish.day);
        select.addEventListener("change", function () {
          dish.day = select.value;
          renderDishes();
          scheduleSave();
        });

        main.appendChild(name);
        main.appendChild(select);

        var actions = document.createElement("div");
        actions.className = "row-actions";
        actions.appendChild(tentativeChip(dish, dish.name));
        actions.appendChild(deleteButton(dish.name, function () {
          state.dishes = state.dishes.filter(function (d) { return d.id !== dish.id; });
          renderAll();
          scheduleSave();
        }));

        li.appendChild(check);
        li.appendChild(main);
        li.appendChild(actions);
        list.appendChild(li);
      });

      group.appendChild(list);
      els.dishBoard.appendChild(group);
    });

    els.noDishes.hidden = anyVisible;
  }

  function renderAll() {
    if (document.activeElement !== els.weekLabel) els.weekLabel.value = state.weekLabel;
    renderCounts();
    renderDishes();
    renderStore("regular", els.regularList, els.noRegular, "Regular");
    renderStore("patel", els.patelList, els.noPatel, "Patel");
  }

  function shoppingListText() {
    function section(title, items) {
      var lines = [title];
      items.forEach(function (item) {
        var line = "- " + (item.done ? "[x] " : "[ ] ") + item.name;
        if (item.qty) line += " — " + item.qty;
        if (item.tentative) line += " (tentative)";
        lines.push(line);
      });
      return lines.join("\n");
    }
    var dishLines = state.dishes.map(function (dish) {
      var day = DAYS.filter(function (d) { return d.value === dish.day; })[0];
      return "- " + dish.name + " (" + (day ? day.label : "Unassigned") + ")" + (dish.tentative ? " (tentative)" : "");
    });
    return [
      "Weekly Grocery and Meal Plan — " + state.weekLabel,
      "",
      section("Regular", state.stores.regular),
      "",
      section("Patel", state.stores.patel),
      "",
      "Dishes",
      dishLines.join("\n")
    ].join("\n");
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
        resolve();
      } catch (e) { reject(e); }
      document.body.removeChild(area);
    });
  }

  // Wire up controls.
  dayOptions(els.newDishDay, "unassigned");
  els.weekLabel.addEventListener("input", function () {
    state.weekLabel = els.weekLabel.value;
    scheduleSave();
  });
  els.search.addEventListener("input", function () {
    searchQuery = els.search.value.trim().toLowerCase();
    renderDishes();
    renderStore("regular", els.regularList, els.noRegular, "Regular");
    renderStore("patel", els.patelList, els.noPatel, "Patel");
  });
  els.copyBtn.addEventListener("click", function () {
    copyText(shoppingListText()).then(function () {
      els.copyStatus.textContent = "Shopping list copied.";
    }).catch(function () {
      els.copyStatus.textContent = "Copy didn't work here — select and copy manually.";
    });
  });
  els.clearCheckedBtn.addEventListener("click", function () {
    var count = state.stores.regular.concat(state.stores.patel)
      .filter(function (i) { return i.done; }).length;
    if (count === 0) {
      els.copyStatus.textContent = "No checked items to clear.";
      return;
    }
    if (!window.confirm("Clear " + count + " checked item" + (count === 1 ? "" : "s") + " from Regular and Patel?")) return;
    ["regular", "patel"].forEach(function (key) {
      state.stores[key] = state.stores[key].filter(function (i) { return !i.done; });
    });
    renderAll();
    scheduleSave();
  });

  document.querySelectorAll("[data-add-store]").forEach(function (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var storeKey = form.getAttribute("data-add-store");
      var name = form.elements.name.value.trim();
      if (!name) return;
      state.stores[storeKey].push({
        id: makeId("item"),
        name: name,
        qty: form.elements.qty.value.trim(),
        tentative: form.elements.tentative.checked,
        done: false
      });
      form.reset();
      renderAll();
      scheduleSave();
      form.elements.name.focus();
    });
  });

  els.addDishForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var name = els.newDishName.value.trim();
    if (!name) return;
    state.dishes.push({
      id: makeId("dish"),
      name: name,
      day: els.newDishDay.value,
      tentative: els.newDishTentative.checked,
      done: false
    });
    els.newDishName.value = "";
    els.newDishTentative.checked = false;
    renderAll();
    scheduleSave();
    els.newDishName.focus();
  });

  // Initial load.
  var local = loadLocal();
  if (local) state = local;
  renderAll();

  if (!configured) {
    showLocal("Saved on this device only. Add Supabase details in config.js to share edits.");
  } else {
    setBanner("shared", "Shared — everyone with the link can edit", "Loading the shared list…");
    fetchRemote().then(function (remote) {
      if (remote) {
        state = remote;
        lastRemoteJson = JSON.stringify(remote);
        saveLocal();
        renderAll();
        showShared("Up to date as of " + timeNow() + ".");
      } else {
        // Remote row exists but data is empty ({}): seed it once.
        if (!local) state = seedState();
        renderAll();
        dirty = true;
        return pushRemote().then(function () {
          dirty = false;
          saveLocal();
          showShared("Shared list created at " + timeNow() + ".");
        });
      }
    }).catch(function () {
      showLocal("Couldn't reach the shared list — showing the copy saved on this device.");
    });
    window.setInterval(pollRemote, 6000);
  }
})();
