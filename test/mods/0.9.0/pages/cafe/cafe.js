const $ = (selector) => document.querySelector(selector);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function face({ picture, eyes, at, w, h }, size) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 64 64");
  for (const [x, y] of at) {
    const eye = document.createElementNS(svg.namespaceURI, "rect");
    for (const [k, v] of Object.entries({ x: x - w, y: y - h, width: w * 2, height: h * 2, rx: w, fill: eyes === "dark" ? "#0b0d14" : "#fff" })) eye.setAttribute(k, v);
    svg.append(eye);
  }
  const box = el("div", { className: "face" }, el("img", { src: picture, alt: "" }), svg);
  box.style.setProperty("--s", `${size}px`);
  return box;
}

function table(job, worker) {
  const { steps, needs } = job;
  const card = el("div", { className: "table" }, el("b", { textContent: job.title }), el("p", { textContent: needs?.kind === "approve" ? "Ready to serve" : job.now || job.project }));
  if (needs?.kind === "approve") card.append(el("button", { textContent: "Serve it", onclick: () => serve(job) }));
  else if (steps) {
    const done = el("i");
    done.style.width = `${(steps.done / Math.max(1, steps.of)) * 100}%`;
    card.append(el("div", { className: "steps" }, done));
  }
  return el("div", { className: "seat" }, face(worker, 92), card);
}

async function serve(job) {
  const { state, why } = await twin.do("job.approve", { job: job.id });
  $("#say").textContent = state === "done" ? `Served: ${job.title}` : state === "declined" ? "Keeping it warm" : why;
}

const source = ({ value, failed }, name, words) => (value ? `${words(value)}${failed ? " (old)" : ""}` : `${failed ? "No news on" : "Asking about"} the ${name}`);

twin.on(({ jobs, about, sources }) => {
  $("#barista").replaceChildren(face(about.look.twin, 150));
  $("#weather").textContent = source(sources.weather, "weather", (w) => `${w.temperature}° outside`);
  $("#beans").textContent = source(sources.beans, "beans", (b) => `Beans ฿${b.price}, ${b.change > 0 ? "+" : ""}${b.change} today`);
  $("#beans").classList.toggle("old", sources.beans.failed !== null);
  document.body.classList.toggle("night", sources.weather.value?.isDay === false);
  $("#tables").replaceChildren(...(jobs.length ? jobs.map((j) => table(j, about.look.worker)) : [el("p", { className: "empty", textContent: "No orders yet. The café is open." })]));
});

twin.when("job.done", ({ job }) => {
  $("#say").textContent = `Order up: ${job.title}`;
  $("#barista").classList.add("hop");
  setTimeout(() => $("#barista").classList.remove("hop"), 1600);
});
