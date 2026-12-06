// Loaded on every visit, and tiny: it waits for the visitor to accept the warning and press a
// button, and only then loads the upgrade demo (starknet.js, Falcon-512). The scanner never
// depends on it.
const $ = (id) => document.getElementById(id);
const ack = $("pq-ack"), go = $("pq-connect"), load = $("pq-r-load");

if (ack && go && load) {
  const sync = () => { go.disabled = load.disabled = !ack.checked; };
  ack.addEventListener("change", sync);
  sync();

  let pending = null;
  const start = (btn, action) => async () => {
    if (pending || !ack.checked) return;
    const label = btn.textContent;
    btn.disabled = true;
    btn.classList.add("busy");
    btn.textContent = "Loading…";
    pending = import("./main.js");
    try {
      const m = await pending;
      ack.removeEventListener("change", sync);
      go.removeEventListener("click", onGo);
      load.removeEventListener("click", onLoad);
      btn.textContent = label;
      btn.classList.remove("busy");
      m.init(ack.checked ? action : null);
    } catch (e) {
      pending = null;
      btn.textContent = label;
      btn.classList.remove("busy");
      sync();
      const out = $(action === "restore" ? "pq-r-out" : "pq-s1-out");
      out.className = "st bad";
      out.textContent = "The demo code did not load. Check your connection and try again.";
    }
  };
  const onGo = start(go, "connect");
  const onLoad = start(load, "restore");
  go.addEventListener("click", onGo);
  load.addEventListener("click", onLoad);
}
