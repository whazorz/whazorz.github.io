(() => {
  "use strict";

  const CONTACT_EMAIL = "whazorz.design@gmail.com";
  const FORM_ENDPOINT = `https://formsubmit.co/ajax/${CONTACT_EMAIL}`;
  const IMAGES_DIR = "images";
  const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|svg|bmp|jfif|tiff?)$/i;

  // Fallback list used only when directory listing and GitHub API are unavailable (e.g., file:// or offline)
  const FALLBACK_IMAGE_FILES = [
    "logo1.jpg",
    "logo2.png",
    "logo3.jpg",
    "logo4.jpg",
    "logo5.jpg",
    "poster13.jpg",
    "poster14.jpg",
    "poster15.png",
    "poster16.jpg",
    "profile2.jpg",
    "profile3.jpg"
  ];

  const TYPE_METADATA = {
    poster: { label: "Poster / Flyer", typical: "€20 – €50", defaultBudget: "25 - 50" },
    logo: { label: "Logo / Brand Mark", typical: "€35 – €90", defaultBudget: "50 - 100" },
    banner: { label: "Banner / Visual Art", typical: "€10 – €25", defaultBudget: "15 - 25" },
    custom: { label: "Custom Pack", typical: "€100+", defaultBudget: "100+" }
  };

  // DOM References
  const galleryGrid = document.getElementById("portfolio-gallery");
  const galleryCountEl = document.getElementById("gallery-count");

  const lightbox = document.getElementById("lightbox");
  const lightboxBackdrop = document.getElementById("lightbox-backdrop");
  const lightboxImg = document.getElementById("lightbox-img");
  const lightboxIndex = document.getElementById("lightbox-index");
  const lbPrev = document.getElementById("lb-prev");
  const lbNext = document.getElementById("lb-next");
  const lbClose = document.getElementById("lb-close");
  const lbRequest = document.getElementById("lb-request");

  const rateItems = document.querySelectorAll(".rate-item");
  const typePills = document.querySelectorAll("#type-pills .choice-pill");
  const budgetPills = document.querySelectorAll("#budget-pills .choice-pill");
  const designTypeInput = document.getElementById("design-type");
  const customBudgetInput = document.getElementById("custom-budget");
  const liveBudgetBadge = document.getElementById("live-budget-badge");
  const rateHint = document.getElementById("rate-hint");

  const contactForm = document.getElementById("contact-form");
  const clientNameInput = document.getElementById("client-name");
  const clientEmailInput = document.getElementById("client-email");
  const projectBriefInput = document.getElementById("project-brief");
  const formHoneyInput = document.getElementById("form-honey");
  const formSubjectInput = document.getElementById("form-subject");
  const submitBtn = document.getElementById("submit-btn");
  const formFeedback = document.getElementById("form-feedback");
  const copyEmailBtn = document.getElementById("copy-email-btn");

  let galleryItems = [];
  let currentColCount = getColumnCount();
  let lightboxPos = 0;
  let isSubmitting = false;

  // ---------- Folder Discovery & Image Loading ----------
  function getColumnCount() {
    const w = window.innerWidth;
    if (w <= 480) return 1;
    if (w <= 760) return 2;
    if (w <= 1100) return 3;
    return 4;
  }

  function safeDecode(str) {
    try {
      return decodeURIComponent(str);
    } catch {
      return str;
    }
  }

  function buildImageSrc(relPath) {
    const encoded = relPath
      .split("/")
      .filter(Boolean)
      .map(encodeURIComponent)
      .join("/");
    return `${IMAGES_DIR}/${encoded}`;
  }

  async function listFromLocalDirectory(subPath = "", visited = new Set()) {
    const cleanSub = subPath.replace(/^\/+/, "");
    if (visited.has(cleanSub)) return [];
    visited.add(cleanSub);

    const dirUrl = cleanSub ? `${IMAGES_DIR}/${cleanSub}` : `${IMAGES_DIR}/`;

    try {
      const res = await fetch(dirUrl, { cache: "no-store" });
      if (!res.ok) return cleanSub ? [] : null;
      const contentType = res.headers.get("content-type") || "";
      if (!contentType.includes("text/html")) return cleanSub ? [] : null;

      const html = await res.text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      const anchors = Array.from(doc.querySelectorAll("a[href]"));
      const files = [];
      const subDirs = [];

      anchors.forEach(a => {
        const rawHref = (a.getAttribute("href") || "").trim();
        if (!rawHref || rawHref.startsWith("?") || rawHref.startsWith("#")) return;
        if (rawHref === "../" || rawHref === "./" || rawHref === "/") return;

        const cleanHref = rawHref.split("?")[0].split("#")[0];
        if (!cleanHref) return;

        // Ignore links climbing outside /images/
        if (cleanHref.startsWith("/") && !cleanHref.startsWith(`/${IMAGES_DIR}/`)) return;
        if (cleanHref.includes("..")) return;

        const isDir = cleanHref.endsWith("/");
        let relName = cleanHref;

        if (relName.startsWith(`/${IMAGES_DIR}/`)) {
          relName = relName.slice(IMAGES_DIR.length + 2);
        } else {
          const leaf = relName.split("/").filter(Boolean).pop() || "";
          relName = cleanSub ? `${cleanSub}${leaf}${isDir ? "/" : ""}` : `${leaf}${isDir ? "/" : ""}`;
        }

        relName = safeDecode(relName).replace(/^\/+/, "");
        if (!relName) return;

        if (isDir) {
          const normalizedDir = relName.endsWith("/") ? relName : `${relName}/`;
          if (!visited.has(normalizedDir)) subDirs.push(normalizedDir);
        } else if (IMAGE_EXT_RE.test(relName) && !files.includes(relName)) {
          files.push(relName);
        }
      });

      if (subDirs.length) {
        const nestedLists = await Promise.all(
          subDirs.map(dir => listFromLocalDirectory(dir, visited))
        );
        nestedLists.forEach(list => {
          if (Array.isArray(list)) {
            list.forEach(item => {
              if (!files.includes(item)) files.push(item);
            });
          }
        });
      }

      return files;
    } catch {
      return cleanSub ? [] : null;
    }
  }

  async function listFromGitHubRepo() {
    if (!location.protocol.startsWith("http")) return null;
    try {
      const host = location.hostname.toLowerCase();
      let owner = "whazorz";
      let repo = "whazorz.github.io";

      if (host.endsWith(".github.io")) {
        owner = host.split(".")[0] || owner;
        const seg = location.pathname.split("/").filter(Boolean)[0];
        repo = seg && !seg.includes(".") ? seg : `${owner}.github.io`;
      }

      const treeUrl = `https://api.github.com/repos/${owner}/${repo}/git/trees/HEAD?recursive=1`;
      const res = await fetch(treeUrl, {
        headers: { Accept: "application/vnd.github+json" },
        cache: "no-store"
      });
      if (!res.ok) return null;

      const data = await res.json();
      if (!data || !Array.isArray(data.tree)) return null;

      const prefix = `${IMAGES_DIR}/`;
      return data.tree
        .filter(
          entry =>
            entry.type === "blob" &&
            typeof entry.path === "string" &&
            entry.path.startsWith(prefix) &&
            IMAGE_EXT_RE.test(entry.path)
        )
        .map(entry => entry.path.slice(prefix.length));
    } catch {
      return null;
    }
  }

  async function discoverFolderFilenames() {
    // 1. Live directory listing (Python http.server, Live Server, Apache/Nginx autoindex), including subfolders
    const dirFiles = await listFromLocalDirectory();
    if (dirFiles !== null) return dirFiles;

    // 2. GitHub Pages repository recursive folder listing
    const ghFiles = await listFromGitHubRepo();
    if (ghFiles !== null) return ghFiles;

    // 3. Offline / file:// fallback (each candidate still validated by image load)
    return FALLBACK_IMAGE_FILES;
  }

  function probeImage(relPath) {
    return new Promise(resolve => {
      const src = buildImageSrc(relPath);
      const img = new Image();
      img.onload = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          resolve({
            file: relPath,
            src,
            ratio: img.naturalHeight / img.naturalWidth
          });
        } else {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function createGalleryCard(item, idx) {
    const figure = document.createElement("figure");
    figure.className = "gallery-card";
    figure.tabIndex = 0;
    figure.setAttribute("role", "button");
    figure.setAttribute("aria-label", `Preview artwork ${idx + 1}`);

    const thumb = document.createElement("div");
    thumb.className = "gallery-thumb";
    thumb.style.aspectRatio = `1 / ${item.ratio}`;

    const img = document.createElement("img");
    img.src = item.src;
    img.alt = `Portfolio work ${idx + 1}`;
    img.decoding = "async";
    img.addEventListener("error", () => {
      galleryItems = galleryItems.filter(entry => entry.file !== item.file);
      renderGallery();
    });

    const overlay = document.createElement("div");
    overlay.className = "gallery-overlay";
    overlay.innerHTML = `<span class="gallery-card-zoom">View &nearr;</span>`;

    thumb.appendChild(img);
    figure.appendChild(thumb);
    figure.appendChild(overlay);

    const openHandler = () => openLightbox(idx);
    figure.addEventListener("click", openHandler);
    figure.addEventListener("keydown", e => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openHandler();
      }
    });

    return figure;
  }

  function renderGallery() {
    if (!galleryGrid) return;
    currentColCount = getColumnCount();
    galleryGrid.innerHTML = "";

    if (galleryCountEl) {
      const n = galleryItems.length;
      galleryCountEl.textContent = n === 1 ? "1 WORK" : `${n} WORKS`;
    }

    if (!galleryItems.length) {
      galleryGrid.innerHTML = `<div class="gallery-empty">No images loaded in <code>images/</code>.</div>`;
      return;
    }

    const columns = [];
    const colHeights = new Array(currentColCount).fill(0);

    for (let c = 0; c < currentColCount; c++) {
      const col = document.createElement("div");
      col.className = "masonry-column";
      columns.push(col);
      galleryGrid.appendChild(col);
    }

    galleryItems.forEach((item, idx) => {
      let shortestIdx = 0;
      for (let c = 1; c < currentColCount; c++) {
        if (colHeights[c] < colHeights[shortestIdx]) {
          shortestIdx = c;
        }
      }
      const card = createGalleryCard(item, idx);
      columns[shortestIdx].appendChild(card);
      colHeights[shortestIdx] += item.ratio + 0.08;
    });
  }

  function interleaveVisualRhythm(items) {
    const tall = items.filter(item => item.ratio > 1.1);
    const compact = items.filter(item => item.ratio <= 1.1);
    const ordered = [];
    const maxLen = Math.max(tall.length, compact.length);

    for (let i = 0; i < maxLen; i++) {
      if (i < tall.length) ordered.push(tall[i]);
      if (i < compact.length) ordered.push(compact[i]);
    }
    return ordered;
  }

  async function initGalleryFromFolder() {
    const candidates = await discoverFolderFilenames();
    const uniqueSorted = [...new Set(candidates)].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
    );

    if (!uniqueSorted.length) {
      galleryItems = [];
      renderGallery();
      return;
    }

    const loaded = [];
    let renderScheduled = null;
    let remaining = uniqueSorted.length;

    const flushRender = () => {
      renderScheduled = null;
      const ordered = [...loaded].sort((a, b) =>
        a.file.localeCompare(b.file, undefined, { numeric: true, sensitivity: "base" })
      );
      galleryItems = interleaveVisualRhythm(ordered);
      renderGallery();
      if (galleryCountEl && remaining > 0) {
        galleryCountEl.textContent = `${galleryItems.length} WORKS · LOADING…`;
      }
    };

    await Promise.all(
      uniqueSorted.map(relPath =>
        probeImage(relPath).then(result => {
          remaining -= 1;
          if (result) loaded.push(result);
          if (remaining === 0) {
            if (renderScheduled) clearTimeout(renderScheduled);
            flushRender();
          } else if (!renderScheduled && loaded.length > 0) {
            renderScheduled = setTimeout(flushRender, 60);
          }
        })
      )
    );
  }

  window.addEventListener("resize", () => {
    const nextCount = getColumnCount();
    if (nextCount !== currentColCount) {
      renderGallery();
    }
  });

  // ---------- Lightbox ----------
  function updateLightboxView() {
    const item = galleryItems[lightboxPos];
    if (!item) return;
    const total = String(galleryItems.length).padStart(2, "0");
    const pos = String(lightboxPos + 1).padStart(2, "0");

    lightboxImg.src = item.src;
    lightboxImg.alt = `Portfolio work ${pos}`;
    lightboxIndex.textContent = `${pos} / ${total}`;
  }

  function openLightbox(index) {
    if (!lightbox || !galleryItems.length) return;
    lightboxPos = (index + galleryItems.length) % galleryItems.length;
    updateLightboxView();
    lightbox.hidden = false;
    document.body.style.overflow = "hidden";
    lbClose.focus();
  }

  function closeLightbox() {
    if (!lightbox || lightbox.hidden) return;
    lightbox.hidden = true;
    lightboxImg.src = "";
    document.body.style.overflow = "";
  }

  function stepLightbox(delta) {
    if (!galleryItems.length) return;
    lightboxPos = (lightboxPos + delta + galleryItems.length) % galleryItems.length;
    updateLightboxView();
  }

  lbPrev?.addEventListener("click", () => stepLightbox(-1));
  lbNext?.addEventListener("click", () => stepLightbox(1));
  lbClose?.addEventListener("click", closeLightbox);
  lightboxBackdrop?.addEventListener("click", closeLightbox);

  document.addEventListener("keydown", e => {
    if (lightbox.hidden) return;
    if (e.key === "Escape") closeLightbox();
    if (e.key === "ArrowLeft") stepLightbox(-1);
    if (e.key === "ArrowRight") stepLightbox(1);
  });

  lbRequest?.addEventListener("click", () => {
    const item = galleryItems[lightboxPos];
    closeLightbox();
    if (item) {
      const refLine = `Reference artwork: ${IMAGES_DIR}/${item.file}`;
      const current = projectBriefInput.value.trim();
      if (!current.includes(item.file)) {
        projectBriefInput.value = current ? `${current}\n${refLine}` : `${refLine}\n`;
      }
    }
    document.getElementById("request-form-card")?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => projectBriefInput?.focus(), 350);
  });

  // ---------- Overall Budget & Design Type Sync ----------
  function formatBudgetDisplay(rawValue) {
    const val = rawValue.trim();
    if (!val) return "Flexible";
    if (val.includes("€") || /eur/i.test(val)) return val;
    if (val.includes("-")) {
      const parts = val.split("-").map(p => `€${p.trim()}`);
      return parts.join(" – ");
    }
    return `€${val}`;
  }

  function getSelectedBudgetText() {
    const customVal = customBudgetInput.value.trim();
    if (customVal) return formatBudgetDisplay(customVal);

    const activePill = document.querySelector("#budget-pills .choice-pill.active");
    return activePill ? formatBudgetDisplay(activePill.dataset.budget) : "Flexible";
  }

  function buildRequestSubject(designType, budgetText) {
    return `[Design Request] ${designType} — Budget: ${budgetText}`;
  }

  function syncFormSubject() {
    if (!formSubjectInput) return;
    const designType = designTypeInput.value.trim() || "Design Request";
    formSubjectInput.value = buildRequestSubject(designType, getSelectedBudgetText());
  }

  function updateBudgetBadge() {
    if (liveBudgetBadge) {
      liveBudgetBadge.textContent = `Budget: ${getSelectedBudgetText()}`;
    }
    syncFormSubject();
  }

  function selectBudgetPreset(budgetKey) {
    budgetPills.forEach(pill => {
      pill.classList.toggle("active", pill.dataset.budget === budgetKey);
    });
    customBudgetInput.value = "";
    updateBudgetBadge();
  }

  function selectDesignType(typeKey, syncBudget = true) {
    const meta = TYPE_METADATA[typeKey];
    if (!meta) return;

    typePills.forEach(pill => {
      pill.classList.toggle("active", pill.dataset.type === typeKey);
    });

    rateItems.forEach(item => {
      item.classList.toggle("is-active", item.dataset.selectType === typeKey);
    });

    designTypeInput.value = meta.label;
    if (rateHint) {
      rateHint.textContent = `Typical for ${meta.label}: ${meta.typical}`;
    }

    if (syncBudget && !customBudgetInput.value.trim()) {
      selectBudgetPreset(meta.defaultBudget);
    } else {
      syncFormSubject();
    }
  }

  typePills.forEach(pill => {
    pill.addEventListener("click", () => {
      selectDesignType(pill.dataset.type, true);
    });
  });

  budgetPills.forEach(pill => {
    pill.addEventListener("click", () => {
      selectBudgetPreset(pill.dataset.budget);
    });
  });

  customBudgetInput?.addEventListener("input", () => {
    const hasCustom = customBudgetInput.value.trim().length > 0;
    if (hasCustom) {
      budgetPills.forEach(p => p.classList.remove("active"));
    } else if (!document.querySelector("#budget-pills .choice-pill.active")) {
      const activeType = document.querySelector("#type-pills .choice-pill.active")?.dataset.type || "poster";
      selectBudgetPreset(TYPE_METADATA[activeType].defaultBudget);
    }
    updateBudgetBadge();
  });

  rateItems.forEach(item => {
    item.addEventListener("click", () => {
      const typeKey = item.dataset.selectType;
      const budgetKey = item.dataset.selectBudget;
      selectDesignType(typeKey, false);
      selectBudgetPreset(budgetKey);
      document.getElementById("request-form-card")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });

  // ---------- Clipboard Helper ----------
  async function copyToClipboard(text, btn, defaultText, successText = "Copied!") {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const helper = document.createElement("textarea");
        helper.value = text;
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        helper.remove();
      }
      if (btn) {
        btn.textContent = successText;
        setTimeout(() => {
          btn.textContent = defaultText;
        }, 2000);
      }
    } catch {
      if (btn) btn.textContent = CONTACT_EMAIL;
    }
  }

  copyEmailBtn?.addEventListener("click", () => {
    copyToClipboard(CONTACT_EMAIL, copyEmailBtn, "Copy Email", "Copied!");
  });

  // ---------- Contact Form -> whazorz.design@gmail.com ----------
  function showFormFeedback(kind, titleText, descText, focusEl = null) {
    formFeedback.hidden = false;
    formFeedback.className = `form-feedback ${kind === "success" ? "is-success" : "is-error"}`;
    formFeedback.textContent = "";

    const titleEl = document.createElement("span");
    titleEl.className = "feedback-title";
    titleEl.textContent = titleText;

    const descEl = document.createElement("p");
    descEl.className = "feedback-desc";
    descEl.textContent = descText;

    formFeedback.appendChild(titleEl);
    formFeedback.appendChild(descEl);

    if (focusEl) focusEl.focus();
  }

  contactForm?.addEventListener("submit", async e => {
    e.preventDefault();
    if (isSubmitting) return;

    const name = clientNameInput.value.trim();
    const email = clientEmailInput.value.trim();
    const designType = designTypeInput.value.trim() || "Design Request";
    const budgetText = getSelectedBudgetText();
    const brief = projectBriefInput.value.trim();

    if (!name) {
      showFormFeedback("error", "Please complete the form", "Enter your name or studio name.", clientNameInput);
      return;
    }

    const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!emailValid) {
      showFormFeedback("error", "Please complete the form", "Enter a valid reply email address.", clientEmailInput);
      return;
    }

    if (!brief) {
      showFormFeedback("error", "Please complete the form", "Describe your design idea or project brief.", projectBriefInput);
      return;
    }

    if (window.location.protocol === "file:") {
      showFormFeedback(
        "error",
        "Open via web server to send",
        `Direct form submission requires an http:// or https:// page (such as https://whazorz.github.io or a local server), not a local file:// path.`
      );
      return;
    }

    const subject = buildRequestSubject(designType, budgetText);
    const defaultBtnText = submitBtn ? submitBtn.textContent : "";

    isSubmitting = true;
    formFeedback.hidden = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Sending Request…";
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(FORM_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({
          name,
          email,
          design_type: designType,
          budget: budgetText,
          brief,
          _subject: subject,
          _replyto: email,
          _template: "table",
          _captcha: "false",
          _honey: formHoneyInput ? formHoneyInput.value : ""
        }),
        signal: controller.signal
      });

      let data = null;
      try {
        data = await response.json();
      } catch {
        data = null;
      }

      const isSuccess =
        response.ok &&
        data &&
        (data.success === true || String(data.success).toLowerCase() === "true");

      if (!isSuccess) {
        const apiMessage = data && typeof data.message === "string" ? data.message.trim() : "";
        if (/activat/i.test(apiMessage)) {
          showFormFeedback(
            "error",
            "Activation needed (one-time setup)",
            `FormSubmit sent a confirmation link to ${CONTACT_EMAIL}. Open that inbox (check Spam too) and click "Activate Form" once — after that, requests send directly.`
          );
        } else {
          showFormFeedback(
            "error",
            "Could not send request",
            apiMessage
              ? `${apiMessage} You can also email ${CONTACT_EMAIL} directly.`
              : `Unable to send your request right now. Please try again or email ${CONTACT_EMAIL} directly.`
          );
        }
        return;
      }

      showFormFeedback(
        "success",
        `Request sent to ${CONTACT_EMAIL}`,
        `Thank you, ${name}. Your ${designType} request (${budgetText}) has been delivered — expect a reply at ${email}.`
      );

      clientNameInput.value = "";
      clientEmailInput.value = "";
      projectBriefInput.value = "";
      customBudgetInput.value = "";
      if (formHoneyInput) formHoneyInput.value = "";
      selectDesignType("poster", true);
    } catch (err) {
      if (err && err.name === "AbortError") {
        showFormFeedback(
          "error",
          "Request timed out",
          `The mail service took too long to respond. Please try again or email ${CONTACT_EMAIL} directly.`
        );
      } else {
        showFormFeedback(
          "error",
          "Network error",
          `Could not reach the mail service. Check your connection and try again, or email ${CONTACT_EMAIL} directly.`
        );
      }
    } finally {
      clearTimeout(timeoutId);
      isSubmitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = defaultBtnText;
      }
    }
  });

  // ---------- Init ----------
  initGalleryFromFolder();
  selectDesignType("poster", true);
})();
