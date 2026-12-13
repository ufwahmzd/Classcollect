// Classcollect notes website.
// Reads notes.json (written by scripts/build.py) and shows courses, notes and search.
// Pages are addressed by the URL hash:  #/  ·  #/course/<id>  ·  #/note/<path>  ·  #/search/<query>

(function () {
  "use strict";

  const sidebar = document.getElementById("sidebar");
  const content = document.getElementById("content");
  const search = document.getElementById("search");
  const menuBtn = document.getElementById("menu-btn");

  let courses = [];
  const notesByPath = new Map();

  // ---------- helpers ----------

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[c]);
  }

  function noteHref(note) { return "#/note/" + encodeURI(note.path); }
  function courseHref(course) { return "#/course/" + encodeURIComponent(course.id); }

  function renderMarkdown(md, basePath) {
    const html = window.marked ? marked.parse(md) : "<pre>" + esc(md) + "</pre>";
    const clean = window.DOMPurify ? DOMPurify.sanitize(html) : esc(md);
    const box = document.createElement("div");
    box.innerHTML = clean;
    // Make relative links and images work from inside the note's folder.
    const dir = basePath.replace(/[^/]*$/, "");
    box.querySelectorAll("img[src], a[href]").forEach((el) => {
      const attr = el.tagName === "IMG" ? "src" : "href";
      const val = el.getAttribute(attr);
      if (!val || /^([a-z]+:|#|\/)/i.test(val)) return;
      const target = new URL(val, "https://x/" + dir).pathname.slice(1);
      if (attr === "href" && notesByPath.has(decodeURI(target))) {
        el.setAttribute("href", "#/note/" + target);
      } else {
        el.setAttribute(attr, target);
      }
    });
    box.querySelectorAll("a[href^='http']").forEach((a) => {
      a.target = "_blank";
      a.rel = "noopener";
    });
    return box.innerHTML;
  }

  function plain(md) {
    return md
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/[#>*_`|~-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function setActive(path) {
    sidebar.querySelectorAll("a.active").forEach((a) => a.classList.remove("active"));
    if (!path) return;
    const link = sidebar.querySelector('a[data-path="' + CSS.escape(path) + '"]');
    if (link) {
      link.classList.add("active");
      link.closest("details").open = true;
    }
  }

  function closeMenu() {
    sidebar.classList.remove("open");
    menuBtn.setAttribute("aria-expanded", "false");
  }

  // ---------- sidebar ----------

  function openCourse(id) {
    const d = sidebar.querySelector('details[data-course="' + CSS.escape(id) + '"]');
    if (d) d.open = true;
  }

  function renderSidebar() {
    if (!courses.length) {
      sidebar.innerHTML = '<p class="muted">No courses yet.</p>';
      return;
    }
    sidebar.innerHTML = courses.map((c) => {
      let html = '<details data-course="' + esc(c.id) + '"><summary>' + esc(c.name) + "</summary>";
      let section = null;
      c.notes.forEach((n) => {
        if (n.section !== section) {
          if (section !== null) html += "</ul>";
          section = n.section;
          html += '<div class="section-label">' + esc(section) + "</div><ul>";
        }
        html += '<li><a href="' + noteHref(n) + '" data-path="' + esc(n.path) + '">' + esc(n.title) + "</a></li>";
      });
      return html + "</ul></details>";
    }).join("");
  }

  // ---------- pages ----------

  function showHome() {
    document.title = "Classcollect";
    const total = courses.reduce((sum, c) => sum + c.notes.length, 0);
    content.innerHTML =
      "<h1>Classcollect</h1>" +
      '<p class="muted">A free, open collection of class notes, summaries and study resources. ' +
      courses.length + " course" + (courses.length === 1 ? "" : "s") + ", " +
      total + " note" + (total === 1 ? "" : "s") + ".</p>" +
      (courses.length
        ? '<div class="course-grid">' + courses.map((c) =>
            '<a class="course-card" href="' + courseHref(c) + '"><h3>' + esc(c.name) +
            '</h3><span class="muted">' + c.notes.length + " note" + (c.notes.length === 1 ? "" : "s") +
            "</span></a>").join("") + "</div>"
        : "<p>No notes yet. Add Markdown files under <code>courses/&lt;course-name&gt;/notes/</code>.</p>");
    setActive(null);
  }

  function showCourse(id) {
    const c = courses.find((x) => x.id === id);
    if (!c) return showNotFound();
    document.title = c.name + " · Classcollect";
    let html = '<div class="breadcrumb"><a href="#/">Home</a></div><h1>' + esc(c.name) + "</h1>";
    let section = null;
    c.notes.forEach((n) => {
      if (n.section !== section) {
        if (section !== null) html += "</ul>";
        section = n.section;
        html += "<h2>" + esc(section) + "</h2><ul>";
      }
      html += '<li><a href="' + noteHref(n) + '">' + esc(n.title) + "</a></li>";
    });
    content.innerHTML = html + "</ul>";
    setActive(null);
    openCourse(c.id);
  }

  function showNote(path) {
    const n = notesByPath.get(path);
    if (!n) return showNotFound();
    const c = courses.find((x) => x.notes.includes(n));
    const i = c.notes.indexOf(n);
    const prev = c.notes[i - 1];
    const next = c.notes[i + 1];
    document.title = n.title + " · " + c.name + " · Classcollect";
    content.innerHTML =
      '<div class="breadcrumb"><a href="#/">Home</a> / <a href="' + courseHref(c) + '">' +
      esc(c.name) + "</a> / " + esc(n.section) + "</div>" +
      '<article class="note">' + renderMarkdown(n.text, n.path) + "</article>" +
      '<nav class="note-nav"><span>' +
      (prev ? '<a href="' + noteHref(prev) + '">← ' + esc(prev.title) + "</a>" : "") +
      "</span><span>" +
      (next ? '<a href="' + noteHref(next) + '">' + esc(next.title) + " →</a>" : "") +
      "</span></nav>";
    setActive(path);
  }

  function showSearch(query) {
    const q = query.trim().toLowerCase();
    document.title = "Search · Classcollect";
    if (search.value !== query) search.value = query;
    if (!q) return showHome();
    const words = q.split(/\s+/);
    const results = [];
    courses.forEach((c) => c.notes.forEach((n) => {
      const body = plain(n.text);
      const hay = (n.title + " " + body).toLowerCase();
      if (!words.every((w) => hay.includes(w))) return;
      const score = words.reduce((s, w) => s + (n.title.toLowerCase().includes(w) ? 10 : 0) +
        hay.split(w).length - 1, 0);
      const at = body.toLowerCase().indexOf(words[0]);
      const start = Math.max(0, at - 60);
      const snippet = (start > 0 ? "…" : "") + body.slice(start, start + 180) + (body.length > start + 180 ? "…" : "");
      results.push({ c, n, score, snippet });
    }));
    results.sort((a, b) => b.score - a.score);
    const mark = (s) => {
      let out = esc(s);
      words.forEach((w) => {
        out = out.replace(new RegExp("(" + esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"), "<mark>$1</mark>");
      });
      return out;
    };
    content.innerHTML =
      "<h1>Search</h1><p class=\"muted\">" + results.length + " result" + (results.length === 1 ? "" : "s") +
      " for “" + esc(query) + "”</p>" +
      results.map((r) =>
        '<div class="result"><a href="' + noteHref(r.n) + '">' + mark(r.n.title) + "</a>" +
        '<div class="where">' + esc(r.c.name) + " · " + esc(r.n.section) + "</div>" +
        "<p>" + mark(r.snippet) + "</p></div>").join("");
    setActive(null);
  }

  function showNotFound() {
    document.title = "Not found · Classcollect";
    content.innerHTML = '<h1>Not found</h1><p>That page doesn’t exist. <a href="#/">Go home</a>.</p>';
    setActive(null);
  }

  // ---------- routing ----------

  function route() {
    const hash = location.hash.replace(/^#\/?/, "");
    const [kind, ...rest] = hash.split("/");
    const arg = decodeURIComponent(rest.join("/"));
    if (kind === "note") showNote(decodeURI(rest.join("/")));
    else if (kind === "course") showCourse(arg);
    else if (kind === "search") showSearch(arg);
    else if (!kind) showHome();
    else showNotFound();
    if (kind !== "search") search.value = "";
    closeMenu();
    window.scrollTo(0, 0);
  }

  let searchTimer;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      const q = search.value;
      const target = q.trim() ? "#/search/" + encodeURIComponent(q) : "#/";
      if (location.hash !== target) history.replaceState(null, "", target);
      showSearch(q);
    }, 150);
  });

  menuBtn.addEventListener("click", () => {
    const open = sidebar.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(open));
  });

  window.addEventListener("hashchange", route);

  fetch("notes.json", { cache: "no-cache" })
    .then((r) => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    })
    .then((data) => {
      courses = data.courses || [];
      courses.forEach((c) => c.notes.forEach((n) => notesByPath.set(n.path, n)));
      renderSidebar();
      route();
    })
    .catch(() => {
      content.innerHTML = "<h1>Couldn’t load notes</h1><p>notes.json is missing. Run <code>python3 scripts/build.py</code> first.</p>";
    });
})();
