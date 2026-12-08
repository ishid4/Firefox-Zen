// Firefox-Zen Site Access: process script (see firefox-zen-site-access.sys.mjs).
// Loaded into every process by Services.ppmm.loadProcessScript. Not a
// userscript (no .uc.js): the loader doesn't run it in windows.
//
// An older-format (Manifest V2) extension's manifest content scripts run on
// every page they match, whatever its permissions. For the extensions
// listed in sharedData "FzSiteAccess:ids", each is swapped for a copy that
// checks permissions (as newer-format extensions' scripts do), so it only
// runs where the extension is allowed now. Swapping back restores the
// originals.

(() => {
  if (globalThis.FzSiteAccessProcess) {
    return;
  }
  const IDS_KEY = "FzSiteAccess:ids";
  // Copy -> the original it stands in for.
  const originals = new WeakMap();

  function copyOf(policy, cs, checkPermissions = true) {
    return new WebExtensionContentScript(policy, {
      matches: cs.matches,
      excludeMatches: cs.excludeMatches,
      jsPaths: cs.jsPaths,
      cssPaths: cs.cssPaths,
      cssOrigin: cs.cssOrigin,
      runAt: cs.runAt,
      world: cs.world,
      allFrames: cs.allFrames,
      matchAboutBlank: cs.matchAboutBlank,
      matchOriginAsFallback: cs.matchOriginAsFallback,
      frameID: cs.frameID,
      originAttributesPatterns: cs.originAttributesPatterns,
      checkPermissions,
    });
  }

  // An older extension's manifest scripts, as identified by their files and
  // matches: also the ones created already checking permissions (marked in
  // its shared data when it started, see markScripts).
  function manifestKeys(policy) {
    const data = Services.cpmm.sharedData.get(`extension/${policy.id}/`);
    const full = u => (/^[a-z-]+:/i.test(u) ? u : policy.getURL(u.replace(/^\//, "")));
    return new Set(
      (data?.contentScripts ?? []).map(o =>
        [...(o.jsPaths ?? []).map(full), "|", ...(o.cssPaths ?? []).map(full), "|", ...(o.matches ?? [])].join(",")
      )
    );
  }
  const keyOf = cs => [...cs.jsPaths, "|", ...cs.cssPaths, "|", ...cs.matches.patterns.map(p => p.pattern)].join(",");

  function swap(id, value) {
    const policy = WebExtensionPolicy.getByID(id);
    if (!policy) {
      return;
    }
    const manifest = !value && policy.manifestVersion < 3 ? manifestKeys(policy) : null;
    for (const cs of policy.contentScripts) {
      if (cs.isUserScript) {
        continue;
      }
      if (!value && !originals.has(cs) && cs.checkPermissions && manifest?.has(keyOf(cs))) {
        const copy = copyOf(policy, cs, false);
        policy.unregisterContentScript(cs);
        policy.registerContentScript(copy);
        continue;
      }
      if (value && !cs.checkPermissions) {
        const copy = copyOf(policy, cs);
        policy.unregisterContentScript(cs);
        policy.registerContentScript(copy);
        originals.set(copy, cs);
      } else if (!value && originals.has(cs)) {
        policy.unregisterContentScript(cs);
        policy.registerContentScript(originals.get(cs));
        originals.delete(cs);
      }
    }
  }

  const listed = () => Services.cpmm.sharedData.get(IDS_KEY) ?? [];
  const run = (id, value) => {
    try {
      swap(id, value);
    } catch (e) {
      Cu.reportError(e);
    }
  };

  globalThis.FzSiteAccessProcess = true;
  Services.cpmm.addMessageListener("FzSiteAccess:Swap", ({ data }) => run(data.id, data.on));
  // Scripts an extension registers later (contentScripts.register), and an
  // extension starting in this process after the swap.
  for (const name of ["Extension:RegisterContentScripts", "Extension:UpdateContentScripts", "Extension:Startup"]) {
    Services.cpmm.addMessageListener(name, ({ data }) => {
      const id = data?.id;
      if (id && listed().includes(id)) {
        Promise.resolve().then(() => run(id, true));
      }
    });
  }
  for (const id of listed()) {
    run(id, true);
  }
})();
