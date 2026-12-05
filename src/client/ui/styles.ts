/**
 * Every stylesheet the workbench owns, written as one string so the client
 * bundle can install it without the host's stylesheet handoff. Colors come
 * from dsh design tokens with the palette of this plugin as the fallback.
 */
export const CSS = `
.dc-root {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC",
    "Hiragino Sans GB", "Microsoft YaHei", "Helvetica Neue", Helvetica, Arial, sans-serif);
  font-size: 13px;
}

/* In dark mode the workbench paints the editor palette — VS Code's Dark Modern —
   instead of the host's blue-tinted layers: the chrome sits one step below the
   code surface the way an editor window layers its panels, and the neutral greys
   keep syntax colors readable. Light mode keeps following the host tokens. */
body[data-ds-dark-theme] .dc-root {
  /* 181818 chrome, 1F1F1F editor, 202020 floating widgets. */
  --dsw-alias-bg-layer-1: #181818;
  --dsw-alias-bg-layer-2: #1f1f1f;
  --dsw-alias-bg-layer-3: #202020;
  --dsw-alias-border-l1: #262626;
  --dsw-alias-border-l2: #2b2b2b;
  --dsw-alias-border-l3: #454545;
  --dsw-alias-label-primary: #cccccc;
  --dsw-alias-label-secondary: #9d9d9d;
  --dsw-alias-label-tertiary: #6e7681;
  --dsw-alias-label-primary-foreground: #ffffff;
  --dsw-alias-interactive-bg-hover: #2a2d2e;
  --dsw-alias-interactive-bg-hover-accent: #37373d;
  --dsw-alias-state-business-primary: #0078d4;
  --dsw-alias-state-business-tertiary: #37373d;
  --dsw-alias-state-success-primary: #89d185;
  --dsw-alias-state-warn-primary: #cca700;
  --dsw-alias-state-warn-tertiary: #ea5c0055;
  --dsw-alias-state-error-primary: #f85149;
  --dsw-alias-link: #4daafc;
  --dsw-alias-button-primary-fill: #0078d4;
  --dsw-alias-button-primary-hover: #026ec1;
  --dsw-alias-border-selected: #0078d4;
  --dsw-alias-bg-multi-select: #37373d;
}

/* Toolbar of the workbench. On macOS the window chrome floats over the panel's
   top-left: the traffic lights plus the host's leading controls, which appear
   exactly while the sidebar is folded — the state this panel puts the shell in.
   The frame publishes the band they occupy as --dsh-frame-leading-clearance, so
   the toolbar's own controls start after it instead of stacking the explorer
   toggle and the path underneath the native buttons. */
.dc-topbar {
  height: 40px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px 0 max(10px, var(--dsh-frame-leading-clearance, 0px));
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  -webkit-app-region: drag;
}

.dc-topbar > * { -webkit-app-region: no-drag; }

.dc-crumbs {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 13px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.dc-crumb { color: var(--dsw-alias-label-secondary, #8a93a3); }
.dc-crumb:last-child { color: var(--dsw-alias-label-primary, #e6e9ef); }
.dc-crumb-sep { opacity: 0.4; }

.dc-spacer { flex: 1 1 auto; }

.dc-iconbtn {
  height: 26px;
  min-width: 26px;
  padding: 0 8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  border: 1px solid transparent;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 13px;
  font-family: inherit;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}
@media (hover: hover) {
  .dc-iconbtn:hover { background: var(--dsw-alias-bg-layer-3, #1e232b); color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-iconbtn:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }
.dc-iconbtn[data-active="true"] {
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dc-iconbtn[data-primary="true"] {
  background: var(--dsw-alias-button-primary-fill, #4d6bfe);
  color: var(--dsw-alias-label-primary-foreground, #fff);
  border-color: transparent;
}
@media (hover: hover) {
  .dc-iconbtn[data-primary="true"]:hover { background: var(--dsw-alias-button-primary-hover, #3b5bfd); color: var(--dsw-alias-label-primary-foreground, #fff); }
}

/* Conversation-header entry that opens the workbench from the top-right. */
.dc-entry {
  color: var(--dsw-alias-label-secondary);
  font-weight: 500;
}
/* The glyph carries the product accent so the entry reads as a mode switch
   rather than one more grey header icon. */
.dc-entry svg { color: var(--dsw-alias-state-business-primary); }
@media (hover: hover) {
  .dc-entry:hover { color: var(--dsw-alias-label-primary); }
}
.dc-entry-label { font-weight: 500; }
/* The label is the first thing to go when the header row runs out of room. */
@media (max-width: 1100px) {
  .dc-entry-label { display: none; }
}

.dc-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
}

.dc-explorer {
  flex: 0 0 auto;
  min-width: 180px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}

/* Narrow frame: the explorer becomes a 48px icon rail and reveals the full
   tree over the editor on hover or keyboard focus. */
.dc-explorer[data-narrow="true"] {
  position: relative;
  flex: 0 0 48px;
  width: 48px;
  min-width: 48px;
  border-right: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}
.dc-explorer-rail {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 0;
}
.dc-explorer-rail-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  margin-bottom: 4px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
}
.dc-explorer-flyout {
  display: none;
  position: absolute;
  left: 48px;
  top: 0;
  bottom: 0;
  width: 264px;
  z-index: 7;
  flex-direction: column;
  border-right: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  box-shadow: var(--dsw-elevation-panel);
}
.dc-explorer[data-narrow="true"]:hover .dc-explorer-flyout,
.dc-explorer[data-narrow="true"]:focus-within .dc-explorer-flyout {
  display: flex;
}
.dc-explorer-flyout .dc-explorer-head { height: 34px; }

/* View title bar: title on the left, view actions on the right. */
.dc-explorer-head {
  height: 35px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 1px;
  padding: 0 4px 0 12px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
}
.dc-explorer-title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Scroll host: Open Editors and the root row scroll with the tree. */
.dc-explorer-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding-bottom: 8px;
}

/* Collapsible group such as Open Editors. */
.dc-section {
  display: flex;
  flex-direction: column;
}
.dc-section-head {
  height: 22px;
  display: flex;
  align-items: center;
  gap: 1px;
  padding-right: 4px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.dc-section-twistie {
  width: 16px;
  height: 16px;
  margin-left: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  cursor: pointer;
}
.dc-section-title {
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dc-tree {
  flex: 1 1 auto;
  min-height: 0;
  outline: none;
  padding-bottom: 4px;
}

/* One list row: 22px like VS Code's explorer, whole-row selection, no accent
   bar on the left. */
.dc-row {
  width: 100%;
  height: 22px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 6px 0 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: inherit;
  font-size: 13px;
  line-height: 22px;
  text-align: left;
  cursor: pointer;
  position: relative;
  user-select: none;
}
@media (hover: hover) {
  .dc-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dc-row[data-selected] {
  background: var(--dsw-alias-bg-multi-select);
  color: var(--dsw-alias-label-primary, #e6e9ef);
}
.dc-row:focus-visible {
  outline: 1px solid var(--dsw-alias-border-selected, #4d6bfe);
  outline-offset: -1px;
}

/* Indent guides: one 8px cell per level, each drawing its own hairline. */
.dc-indents { display: inline-flex; height: 100%; flex: 0 0 auto; }
.dc-indent {
  width: 8px;
  height: 100%;
  flex: 0 0 auto;
  border-left: 0.5px solid var(--dsw-alias-border-l1, #1e2228);
}
.dc-twistie {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--dsw-alias-label-tertiary, #5a6373);
}
.dc-row-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* Secondary path shown by Open Editors rows. */
.dc-row-desc {
  flex: 0 1 auto;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 12px;
}
.dc-row-dot {
  width: 6px;
  height: 6px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: var(--dsw-alias-state-warn-primary, #f0883e);
}
/* Working-tree decoration, the way VS Code colors a changed file: green for a
   path the baseline never had, yellow for an edited one, red for a deletion. */
.dc-row-name[data-change="added"] { color: var(--dsw-alias-state-success-primary, #73c991); }
.dc-row-name[data-change="modified"] { color: var(--dsw-alias-state-warn-primary, #e2c08d); }
.dc-row-name[data-change="deleted"] { color: var(--dsw-alias-state-error-primary, #c74e39); }
/* Trailing status letter, in the same color as the name it belongs to. */
.dc-row-change {
  flex: 0 0 auto;
  width: 14px;
  text-align: center;
  font-size: 10px;
  font-weight: 600;
  line-height: 14px;
}
.dc-row-change[data-kind="added"] { color: var(--dsw-alias-state-success-primary, #73c991); }
.dc-row-change[data-kind="modified"] { color: var(--dsw-alias-state-warn-primary, #e2c08d); }
.dc-row-change[data-kind="deleted"] { color: var(--dsw-alias-state-error-primary, #c74e39); }
/* Match count a filtered directory carries. */
.dc-badge {
  flex: 0 0 auto;
  min-width: 15px;
  height: 14px;
  padding: 0 4px;
  border-radius: 7px;
  background: var(--dsw-alias-state-business-tertiary);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  font-size: 10px;
  line-height: 14px;
  text-align: center;
}
/* Per-row close action in Open Editors, revealed on hover or selection. */
.dc-row-close {
  display: none;
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-xs, 4px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  cursor: pointer;
}
.dc-row-editor:hover .dc-row-close,
.dc-row-editor[data-selected] .dc-row-close { display: inline-flex; }
@media (hover: hover) {
  .dc-row-close:hover {
    background: var(--dsw-alias-interactive-bg-hover-accent);
    color: var(--dsw-alias-label-primary, #e6e9ef);
  }
}
.dc-row-root { padding-left: 4px; }
.dc-row-editor { padding-left: 4px; }
.dc-tree .dc-row { padding-left: 4px; }
/* The section header is 22px tall, so its action must not use the 26px slot. */
.dc-section-head .dc-iconbtn { width: 18px; height: 18px; }

/* Type-to-filter bar, shown only while a filter is active. */
.dc-find {
  height: 24px;
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 2px 6px 4px;
  padding: 0 4px 0 6px;
  border: 0.5px solid var(--dsw-alias-border-l3, #262b33);
  border-radius: var(--dsw-radius-xs, 4px);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  color: var(--dsw-alias-label-tertiary, #5a6373);
}
.dc-find-text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  color: var(--dsw-alias-label-primary, #e6e9ef);
}
.dc-find-count { flex: 0 0 auto; font-size: 12px; }
.dc-hit {
  background: var(--dsw-alias-state-warn-tertiary);
  color: inherit;
  border-radius: 2px;
}
.dc-tree-empty {
  padding: 10px 12px;
  font-size: 13px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
}

/* Cut rows appear semi-transparent */
.dc-row[data-cut] {
  opacity: 0.45;
}

/* Renaming row (non-interactive wrapper) */
.dc-row-renaming {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  height: 22px;
  padding: 0 6px 0 0;
  box-sizing: border-box;
}

/* View action "more" menu. */
.dc-more { position: relative; display: inline-flex; }
.dc-menu {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 9;
  min-width: 184px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  border: 0.5px solid var(--dsw-alias-border-l3, #262b33);
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  box-shadow: var(--dsw-elevation-panel);
}
.dc-menu-item {
  height: 26px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-xs, 4px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
@media (hover: hover) {
  .dc-menu-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dc-menu-check { width: 12px; display: inline-flex; flex: 0 0 auto; }
.dc-menu-hint { margin-left: auto; color: var(--dsw-alias-label-tertiary, #5a6373); }

/* Inline rename input */
.dc-rename-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 20px;
  padding: 0 6px;
  border: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: inherit;
  font-size: 13px;
  outline: none;
}

/* Context menu */
.dc-ctxmenu {
  position: fixed;
  z-index: 1000;
  min-width: 160px;
  padding: 4px 0;
  border: 0.5px solid var(--dsw-alias-border-l3, #3a4152);
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  box-shadow: var(--dsw-elevation-panel, 0 8px 24px #0006);
  user-select: none;
}

.dc-ctxmenu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 28px;
  padding: 0 12px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}
@media (hover: hover) {
  .dc-ctxmenu-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dc-ctxmenu-item[data-danger="true"] { color: var(--dsw-alias-state-error-primary, #f85149); }

.dc-ctxmenu-sep {
  height: 1px;
  margin: 4px 0;
  background: var(--dsw-alias-border-l2, #262b33);
}

/* Delete confirmation modal */
.dc-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 999;
  background: rgba(0,0,0,0.5);
  display: flex;
  align-items: center;
  justify-content: center;
}

.dc-modal {
  min-width: 300px;
  max-width: 420px;
  padding: 20px 24px;
  border: 0.5px solid var(--dsw-alias-border-l3, #3a4152);
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  box-shadow: var(--dsw-elevation-panel, 0 8px 24px #0006);
}

.dc-modal-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  margin-bottom: 10px;
}

.dc-modal-body {
  font-size: 13px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  margin-bottom: 18px;
  line-height: 1.6;
}

.dc-modal-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

.dc-iconbtn[data-danger="true"] {
  background: var(--dsw-alias-state-error-primary, #f85149);
  color: #fff;
  border-color: transparent;
}
@media (hover: hover) {
  .dc-iconbtn[data-danger="true"]:hover { background: #da3633; }
}

/* Clipboard indicator bar at bottom of explorer */
.dc-clipboard-hint {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  border-top: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}
.dc-clipboard-clear {
  margin-left: auto;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  cursor: pointer;
}
@media (hover: hover) {
  .dc-clipboard-clear:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary, #e6e9ef); }
}


.dc-maincol {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-layer-2, #161a20);
}

.dc-tabs {
  flex: 0 0 auto;
  height: 36px;
  display: flex;
  align-items: stretch;
  gap: 2px;
  padding: 4px 6px 0;
  overflow-x: auto;
  scrollbar-width: none;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}
.dc-tabs::-webkit-scrollbar { display: none; }

.dc-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  max-width: 200px;
  border: 1px solid transparent;
  border-bottom: 0;
  border-radius: var(--dsw-radius-sm, 8px) var(--dsw-radius-sm, 8px) 0 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}
@media (hover: hover) {
  .dc-tab:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dc-tab[data-active="true"] {
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  border-color: var(--dsw-alias-border-l2, #262b33);
}
/* The tab label is its own button so the close control stays separate; the
   base styling lives here rather than inline, otherwise the inherited color
   would override the working-tree decoration below. */
.dc-tab-name {
  max-width: 150px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* The tab strip mirrors the explorer: a changed file keeps its color even
   when the tab is the active one. */
.dc-tab[data-change="added"] .dc-tab-name { color: var(--dsw-alias-state-success-primary, #73c991); }
.dc-tab[data-change="modified"] .dc-tab-name { color: var(--dsw-alias-state-warn-primary, #e2c08d); }
.dc-tab[data-change="deleted"] .dc-tab-name {
  color: var(--dsw-alias-state-error-primary, #c74e39);
  text-decoration: line-through;
}
.dc-tab-dirty { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-business-primary, #4d6bfe); }
/* An agent write waiting for review: distinct from an unsaved user edit. */
.dc-tab-review { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-warn-primary, #f0883e); }
.dc-tab-close {
  border: 0;
  background: transparent;
  color: inherit;
  width: 16px;
  height: 16px;
  border-radius: 4px;
  line-height: 1;
  cursor: pointer;
  opacity: 0.5;
}
@media (hover: hover) {
  .dc-tab-close:hover { opacity: 1; background: var(--dsw-alias-interactive-bg-hover-accent); }
}

.dc-editor-wrap { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
/* The editor sits in the flex flow below the tab strip; an absolutely
   positioned canvas would paint over the tabs. */
.dc-editor { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; }
/* Holds the editor and the preview overlay that can cover it. */
.dc-editor-stack { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }

/* An image tab: the picture itself, never its source text. The checkerboard
   makes a transparent icon visible on both themes. */
.dc-image {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  overflow: auto;
  background-color: var(--dsw-alias-bg-layer-2, #161a20);
  background-image:
    linear-gradient(45deg, rgba(128, 128, 128, 0.12) 25%, transparent 25%),
    linear-gradient(-45deg, rgba(128, 128, 128, 0.12) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, rgba(128, 128, 128, 0.12) 75%),
    linear-gradient(-45deg, transparent 75%, rgba(128, 128, 128, 0.12) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}
.dc-image img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  image-rendering: auto;
}

/* Breadcrumbs: path segments with a per-directory picker, plus the view
   actions (Markdown preview, language mode) on the right. */
.dc-breadcrumbs {
  flex: 0 0 auto;
  height: 28px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, #1e2228);
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 12px;
  white-space: nowrap;
}
/* No overflow clipping here: a crumb's picker is absolutely positioned and
   would be cut off by it. Segments truncate on their own instead. */
.dc-crumb-list { display: flex; align-items: center; gap: 2px; flex: 0 1 auto; min-width: 0; }
.dc-crumb-wrap { position: relative; display: inline-flex; align-items: center; min-width: 0; }
.dc-crumb-sep { flex: 0 0 auto; }
.dc-crumb-item {
  min-width: 0;
  max-width: 180px;
  height: 20px;
  padding: 0 5px;
  overflow: hidden;
  border: 0;
  border-radius: var(--dsw-radius-xs, 4px);
  background: transparent;
  color: inherit;
  font: inherit;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
@media (hover: hover) {
  .dc-crumb-item:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-crumb-item[data-current="true"] { color: var(--dsw-alias-label-secondary, #8a93a3); }
/* The file at the end of the trail carries its working-tree color, so the
   modification is visible even when the active tab sits past the strip edge. */
.dc-crumb-item[data-change="added"] { color: var(--dsw-alias-state-success-primary, #73c991); }
.dc-crumb-item[data-change="modified"] { color: var(--dsw-alias-state-warn-primary, #e2c08d); }
.dc-crumb-item[data-change="deleted"] { color: var(--dsw-alias-state-error-primary, #c74e39); }
.dc-crumb-item[aria-expanded="true"] { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary, #e6e9ef); }
.dc-crumb-sep { opacity: 0.5; }
.dc-crumb-menu {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 40;
  width: max-content;
  min-width: 200px;
  max-width: 320px;
  max-height: 320px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 4px;
  border: 0.5px solid var(--dsw-alias-border-l3, #262b33);
  border-radius: var(--dsw-radius-md, 8px);
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  box-shadow: var(--dsw-elevation-panel);
}
.dc-crumb-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-xs, 4px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
@media (hover: hover) {
  .dc-crumb-row:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary, #e6e9ef); }
}
/* The last crumb sits near the view actions, so its picker opens leftwards. */
.dc-crumb-wrap:last-child .dc-crumb-menu { left: auto; right: 0; }
.dc-crumb-row[data-current="true"] { color: var(--dsw-alias-label-primary, #e6e9ef); }
.dc-crumb-row-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dc-crumb-empty { padding: 6px 8px; color: var(--dsw-alias-label-tertiary, #5a6373); }
.dc-lang { position: relative; display: inline-flex; }
.dc-lang-menu { left: auto; right: 0; max-height: 320px; }

/* Rendered Markdown over the editor; the Monaco instance stays mounted. */
.dc-preview {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-layer-2, #161a20);
}
.dc-preview-body {
  flex: 1 1 auto;
  min-height: 0;
  padding: 16px 28px 48px;
  overflow: auto;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-size: 13px;
  line-height: 1.75;
}
.dc-preview-body > :first-child { margin-top: 0; }
.dc-preview-body h1,
.dc-preview-body h2,
.dc-preview-body h3,
.dc-preview-body h4,
.dc-preview-body h5,
.dc-preview-body h6 { margin: 20px 0 8px; font-weight: 600; line-height: 1.35; }
.dc-preview-body h1 { font-size: 20px; }
.dc-preview-body h2 { font-size: 18px; }
.dc-preview-body h3 { font-size: 16px; }
.dc-preview-body h4 { font-size: 14px; }
.dc-preview-body h5,
.dc-preview-body h6 { font-size: 13px; }
.dc-preview-body p { margin: 0 0 10px; }
.dc-preview-body a { color: var(--dsw-alias-link, #7dcfff); text-decoration: none; }
.dc-preview-body a:hover { text-decoration: underline; }
.dc-preview-body code {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  font-family: var(--ds-font-family-code, "SF Mono", "JetBrains Mono", "Fira Code", Consolas, monospace);
  font-size: 12px;
}
.dc-preview-body pre {
  margin: 0 0 12px;
  padding: 10px 12px;
  overflow: auto;
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}
.dc-preview-body pre code { padding: 0; background: transparent; line-height: 1.6; }
.dc-preview-body ul,
.dc-preview-body ol { margin: 0 0 10px; padding-left: 22px; }
.dc-preview-body li { margin: 2px 0; }
.dc-preview-body blockquote {
  margin: 0 0 12px;
  padding: 2px 12px;
  border-left: 2px solid var(--dsw-alias-border-l3, #262b33);
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-preview-body hr { height: 1px; margin: 16px 0; border: 0; background: var(--dsw-alias-border-l2, #262b33); }
.dc-preview-body table { margin: 0 0 12px; border-collapse: collapse; }
.dc-preview-body th,
.dc-preview-body td {
  padding: 5px 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  text-align: left;
  vertical-align: top;
}
.dc-preview-body th { background: var(--dsw-alias-bg-layer-3, #1e232b); font-weight: 600; }

.dc-empty {
  position: absolute;
  top: 36px;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  text-align: center;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 13px;
}
.dc-empty-title { color: var(--dsw-alias-label-secondary, #8a93a3); font-size: 14px; font-weight: 600; }
.dc-kbd {
  display: inline-block;
  padding: 1px 6px;
  border: 0.5px solid var(--dsw-alias-border-l3, #262b33);
  border-radius: 5px;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  font-family: var(--ds-font-family-code, "SF Mono", "JetBrains Mono", "Fira Code", Consolas, monospace);
  font-size: 12px;
}

.dc-banner {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  font-size: 13px;
  background: var(--dsw-alias-state-warn-tertiary);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}

.dc-chat {
  /* The column's frame owns the width (the splitter writes it), so the pane
     fills that frame instead of sizing to the embedded Conversation body. */
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-left: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}
.dc-chat-head {
  height: 34px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  font-size: 13px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-chat-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The column is narrow, so the header's actions may not shrink the title. */
.dc-chat-head > .dc-iconbtn { flex: 0 0 auto; }
.dc-history-wrap { position: relative; display: inline-flex; flex: 0 0 auto; }
.dc-history { min-width: 276px; max-width: 320px; max-height: 320px; overflow-y: auto; }
.dc-history-item { height: 28px; }
.dc-history-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* The caption is the widest part of the row, so the time may never wrap. */
.dc-history-item > .dc-menu-hint { flex: 0 0 auto; white-space: nowrap; }
.dc-history-running {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dc-history-empty { margin: 0; padding: 8px 10px; font-size: 12px; color: var(--dsw-alias-label-tertiary, #5a6373); }
.dc-chat-body { flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }

/* Working-tree summary docked above the composer, shaped like a review strip:
   a folding count header with the accept / revert / review actions, then one
   row per changed file with its line delta. */
.dc-changes {
  display: flex;
  flex-direction: column;
  min-width: 0;
  /* Clear of the composer card it docks above. */
  margin-bottom: 8px;
  border: 1px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
  overflow: hidden;
  font-size: 12px;
}
.dc-changes-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 0 0 auto;
  min-width: 0;
  height: 34px;
  padding: 0 8px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-changes-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dc-changes-count { flex: 0 0 auto; font-weight: 600; white-space: nowrap; }
.dc-changes-checkpoint {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.dc-changes-action {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
@media (hover: hover) {
  .dc-changes-action:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dc-changes-action[data-kind="keep"] {
  border-color: transparent;
  background: var(--dsw-alias-state-success-primary, #2ea043);
  color: #ffffff;
  font-weight: 600;
}
.dc-changes-action[data-kind="revert"][data-confirming="true"] {
  border-color: var(--dsw-alias-state-error-primary, #f85149);
  color: var(--dsw-alias-state-error-primary, #f85149);
}
.dc-changes-action:disabled { opacity: 0.5; cursor: default; }
.dc-changes-list {
  margin: 0;
  padding: 2px 4px 6px;
  list-style: none;
  max-height: 250px;
  overflow-y: auto;
}
.dc-changes-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 26px;
  padding: 0 6px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font: inherit;
  font-size: 12px;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}
@media (hover: hover) {
  .dc-changes-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dc-changes-row > svg { flex: 0 0 auto; }
.dc-changes-name {
  flex: 0 0 auto;
  max-width: 42%;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dc-changes-name[data-change="added"] { color: var(--dsw-alias-state-success-primary, #73c991); }
.dc-changes-name[data-change="modified"] { color: var(--dsw-alias-state-warn-primary, #e2c08d); }
.dc-changes-name[data-change="deleted"] { color: var(--dsw-alias-state-error-primary, #c74e39); }
.dc-changes-path {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
}
.dc-changes-added {
  flex: 0 0 auto;
  color: var(--dsw-alias-state-success-primary, #3fb950);
  font-variant-numeric: tabular-nums;
}
.dc-changes-deleted {
  flex: 0 0 auto;
  color: var(--dsw-alias-state-error-primary, #f85149);
  font-variant-numeric: tabular-nums;
}
.dc-changes-stat[data-empty="true"] { flex: 0 0 auto; color: var(--dsw-alias-label-tertiary, #5a6373); }
.dc-changes-open { flex: 0 0 auto; display: inline-flex; color: var(--dsw-alias-label-tertiary, #5a6373); }
.dc-changes-error {
  margin: 0;
  padding: 0 10px 8px;
  color: var(--dsw-alias-state-error-primary, #f85149);
  font-size: 11px;
}

/* One card per completed answer, under the prose that named its files: the
   same rows as the docked strip, but scoped to the Turn that wrote them. */
.dc-turn-changes {
  display: flex;
  flex-direction: column;
  min-width: 0;
  max-width: 100%;
  margin: 6px 0 2px;
  border: 1px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
  overflow: hidden;
  font-size: 12px;
}
.dc-turn-changes-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  height: 32px;
  padding: 0 8px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-turn-changes-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 1 auto;
  min-width: 0;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dc-turn-changes-toggle .dc-changes-count { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dc-turn-changes-review {
  flex: 0 0 auto;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font: inherit;
  font-size: 11px;
  line-height: 20px;
  white-space: nowrap;
  cursor: pointer;
}
@media (hover: hover) {
  .dc-turn-changes-review:hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dc-turn-changes-list {
  margin: 0;
  /* A single row carries the whole card, so it keeps the padding a header would. */
  padding: 3px 4px 6px;
  list-style: none;
  max-height: 220px;
  overflow-y: auto;
}
.dc-turn-changes-list:not(:only-child) { padding-top: 0; }
.dc-turn-changes-kind {
  flex: 0 0 auto;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
}
/* A deleted file cannot be opened, so its row states the fact without a gesture. */
.dc-changes-row[data-flat="true"] { cursor: default; }
.dc-changes-row[data-flat="true"]:hover { background: transparent; }
.dc-changes-row[data-flat="true"] .dc-changes-name { text-decoration: line-through; }
/* The workbench already prints a Turn's files in the card above, under the
   answer that wrote them. The shipped deliverables card names the same change
   again in the same place, so it stays out of this panel; the plain
   conversation keeps it. The selector is the attribute that card puts on its
   own root, and it is scoped so nothing outside the workbench is affected. */
[data-dsh-coder-root] [data-changed-files] { display: none; }

.dc-splitter {
  flex: 0 0 auto;
  width: 4px;
  cursor: col-resize;
  background: transparent;
  transition: background 120ms ease;
}
@media (hover: hover) {
  .dc-splitter:hover { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 55%, transparent); }
}
.dc-splitter[data-dragging="true"] { background: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dc-splitter-h { width: auto; height: 4px; cursor: row-resize; }

.dc-terminal {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-top: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}
.dc-terminal-head {
  height: 30px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 6px 0 4px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l1, #1b1f26);
}
.dc-terminal-tabs {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 2px;
  overflow-x: auto;
  scrollbar-width: none;
}
.dc-terminal-tabs::-webkit-scrollbar { display: none; }
.dc-terminal-tab {
  height: 22px;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 180px;
  padding: 0 4px 0 7px;
  border-radius: var(--dsw-radius-xs, 4px);
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 12px;
  cursor: pointer;
  user-select: none;
}
.dc-terminal-tab:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: -2px;
}
@media (hover: hover) {
  .dc-terminal-tab:hover { background: var(--dsw-alias-bg-layer-2, #161a20); color: var(--dsw-alias-label-secondary, #8a93a3); }
}
.dc-terminal-tab[data-active="true"] {
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-primary, #e6e9ef);
}
.dc-terminal-tab-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dc-terminal-tab-close {
  width: 16px;
  height: 16px;
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: inherit;
  opacity: 0;
  cursor: pointer;
}
.dc-terminal-tab[data-active="true"] .dc-terminal-tab-close { opacity: 0.75; }
@media (hover: hover) {
  .dc-terminal-tab:hover .dc-terminal-tab-close { opacity: 0.75; }
  .dc-terminal-tab-close:hover { background: var(--dsw-alias-interactive-bg-hover); opacity: 1; }
}
.dc-terminal-head .dc-iconbtn { width: 22px; height: 22px; min-width: 22px; padding: 0; border-radius: 4px; }
.dc-term-tools { position: relative; display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; }
.dc-term-menu { left: auto; right: 0; max-height: 240px; overflow-y: auto; }
.dc-term-menu-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dc-term-menu-empty { padding: 6px 8px; color: var(--dsw-alias-label-tertiary, #5a6373); font-size: 12px; }
.dc-terminal-body {
  flex: 1 1 auto;
  min-height: 0;
  position: relative;
  display: flex;
}
.dc-terminal-pane { flex: 1 1 0; min-width: 0; min-height: 0; padding: 2px 4px 4px; }
.dc-terminal-pane + .dc-terminal-pane { border-left: 0.5px solid var(--dsw-alias-border-l2, #262b33); padding-left: 6px; }
.dc-term-xterm { width: 100%; height: 100%; }
.dc-terminal-empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 13px;
}

.dc-status {
  height: 24px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 10px;
  font-size: 12px;
  font-weight: 500;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  border-top: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}
.dc-status-ok { color: var(--dsw-alias-state-success-primary, #3fb950); }
.dc-status-warn { color: var(--dsw-alias-state-warn-primary, #f0883e); }

/* Full-panel overlay (currently the diff view): the editor surface, not the
   chrome, because Monaco paints its own columns over it. */
.dc-overlay {
  position: absolute;
  inset: 0;
  z-index: 5;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-layer-2, #161a20);
}
.dc-overlay-head {
  height: 36px;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  font-size: 13px;
}
.dc-overlay-body { flex: 1 1 auto; min-height: 0; position: relative; }
/* Monaco measures its container, which has no content of its own here. */
.dc-overlay-body > .dc-editor { position: absolute; inset: 0; }

/* Agent write review: the inline diff plus a Keep/Undo pair that appears while
   the pointer is over a changed region. */
.dc-review-count { font-size: 12px; color: var(--dsw-alias-label-secondary, #8a93a3); }

.dc-review-actions {
  position: absolute;
  right: 22px;
  bottom: 18px;
  z-index: 6;
  display: flex;
  gap: 6px;
  padding: 4px;
  border: 0.5px solid var(--dsw-alias-border-l3, #3a4152);
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  box-shadow: var(--dsw-elevation-panel, 0 8px 24px #0006);
  opacity: 0;
  pointer-events: none;
  transition: opacity 120ms ease;
}
.dc-review-actions[data-visible="true"] { opacity: 1; pointer-events: auto; }
.dc-review-action {
  height: 24px;
  padding: 0 12px;
  border: 0;
  border-radius: 5px;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.dc-review-action[data-kind="keep"] {
  background: var(--dsw-alias-state-success-primary, #2ea043);
  color: #fff;
}
@media (hover: hover) {
  .dc-review-action[data-kind="keep"]:hover { filter: brightness(1.12); }
}
.dc-review-action[data-kind="undo"] {
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}
@media (hover: hover) {
  .dc-review-action[data-kind="undo"]:hover { background: var(--dsw-alias-interactive-bg-hover); }
}

.dc-panel-empty {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 32px;
  text-align: center;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-panel-empty h2 { margin: 0; font-size: 16px; font-weight: 600; color: var(--dsw-alias-label-primary, #e6e9ef); }
.dc-panel-empty p { margin: 0; max-width: 460px; font-size: 13px; line-height: 1.7; }

.dc-inline-form {
  display: flex;
  gap: 6px;
  padding: 6px 8px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}
.dc-inline-form input {
  flex: 1 1 auto;
  min-width: 0;
  height: 24px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l3, #262b33);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: inherit;
  font-size: 13px;
}
.dc-inline-form input:focus { outline: none; border-color: var(--dsw-alias-state-business-primary, #4d6bfe); }

.dc-toast {
  position: absolute;
  right: 12px;
  bottom: 12px;
  z-index: 8;
  max-width: 380px;
  padding: 8px 12px;
  border: 0.5px solid var(--dsw-alias-border-l3, #262b33);
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-size: 13px;
  box-shadow: var(--dsw-elevation-panel, 0 8px 24px #0006);
}
.dc-toast[data-kind="error"] { border-color: var(--dsw-alias-state-error-primary); }

/* Monaco takes its own fonts and backgrounds; align them with the shell. */
.dc-root .monaco-editor,
.dc-root .monaco-diff-editor { --vscode-editor-background: transparent; }
.dc-root .monaco-editor .margin { background: transparent !important; }

/* The context menu is appended outside the editor element, so it only sees the
   standalone theme's palette. Re-declare the panel palette from the host tokens
   at its own root, so the menu matches the rest of the workbench instead of the
   standalone defaults. */
.context-view.monaco-component {
  --vscode-menu-background: var(--dsw-alias-bg-layer-3, #1e232b);
  --vscode-menu-foreground: var(--dsw-alias-label-primary, #e6e9ef);
  --vscode-menu-border: var(--dsw-alias-border-l3, #262b33);
  --vscode-menu-separatorBackground: var(--dsw-alias-border-l2, #262b33);
  --vscode-menu-selectionBorder: transparent;
  --vscode-list-hoverBackground: var(--dsw-alias-interactive-bg-hover, #ffffff14);
  --vscode-list-hoverForeground: var(--dsw-alias-label-primary, #e6e9ef);
  --vscode-descriptionForeground: var(--dsw-alias-label-secondary, #8a93a3);
  --vscode-disabledForeground: var(--dsw-alias-label-tertiary, #5a6373);
  --vscode-widget-shadow: #00000066;
  --vscode-keybindingLabel-background: var(--dsw-alias-bg-layer-1, #0f1115);
  --vscode-keybindingLabel-foreground: var(--dsw-alias-label-secondary, #8a93a3);
  --vscode-keybindingLabel-border: var(--dsw-alias-border-l3, #262b33);
  --vscode-keybindingLabel-bottomBorder: var(--dsw-alias-border-l2, #262b33);
  /* Monaco 0.58 builds the menu outline, corners and shadow from workbench
     tokens the standalone theme never publishes. An undefined token makes the
     whole shorthand invalid at computed-value time, so the menu loses its
     border, its radius and its shadow instead of degrading to a 1px line. */
  --vscode-strokeThickness: 0px;
  --vscode-cornerRadius-large: var(--dsw-radius-md, 12px);
  --vscode-cornerRadius-medium: var(--dsw-radius-xs, 4px);
  /* The host draws menu outlines with the 0.5px stroke inside the elevation
     panel shadow, so the hairline survives the zero border width above. */
  --vscode-shadow-lg:
    var(--dsw-elevation-panel, 0 0 0 0.5px var(--dsw-alias-border-l3, #262b33), 0 8px 24px #00000066);
  color: var(--vscode-menu-foreground);
}
/* Paint the panel root itself: the menu's scroll surface only covers its own
   content, so submenu gaps and rounded corners would otherwise show the page. */
.context-view.monaco-menu-container.monaco-component {
  background-color: var(--vscode-menu-background);
  color: var(--vscode-menu-foreground);
}

/* Code entry pinned to the window chrome. It rides the frame overlay layer, so
   it is absolute against the whole window; the product publishes its header
   seats only where a Conversation renders them, which is why blank Sessions and
   global panels need this one. */
.dc-shell-entry {
  position: absolute;
  top: 8px;
  right: 12px;
  z-index: 21;
  height: 24px;
  padding: 0 8px;
  display: none;
  align-items: center;
  gap: 5px;
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  -webkit-app-region: no-drag;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}
/* Shown only where the header seat cannot carry the entry: a blank Session
   hides its utilities row, and an entry page (plugin manager, settings) has no
   Conversation header at all. A rendered utilities entry and the workbench
   itself (which has its own 对话 action) both own their copy. */
body:has([data-conversation-header-corner]) .dc-shell-entry,
body:has([data-global-panel]) .dc-shell-entry { display: inline-flex; }
body:has([data-dsh-coder-entry]) .dc-shell-entry,
body:has([data-dsh-coder-root]) .dc-shell-entry { display: none; }
/* Inside a Conversation the entry shares the header's 30px title row and stops
   8px before the corner control (the right-sidebar toggle), so both copies of
   the entry sit on the same line. */
body:has([data-conversation-header-corner]) .dc-shell-entry {
  top: 13px;
  right: 48px;
}
/* The Windows caption row is the chrome band: keep the entry beside the native
   window controls there instead of over the header row below it. */
html[data-windows-titlebar] .dc-shell-entry { top: 7px; right: 148px; }
@media (hover: hover) {
  .dc-shell-entry:hover {
    background: var(--dsw-alias-bg-layer-3, #1e232b);
    color: var(--dsw-alias-label-primary, #e6e9ef);
  }
}
.dc-shell-entry:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }

/* A quote the workbench hands to the composer always carries a summary (file
   or line range). The shipped preview still leads it with its own quote mark,
   which in the narrow conversation column reads as a stray double quote. Such
   chips are drawn as a reference pill instead: file glyph, plain label, quiet
   border, and the shipped close mark on hover. Quotes without a summary (text
   the user selected in the transcript) keep their original look. */
.dc-root [data-quote-preview]:has(> [data-quote-preview-text] [aria-hidden='true']) {
  --dc-quote-glyph: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16' fill='none' stroke='%23000' stroke-width='1.2' stroke-linejoin='round'%3E%3Cpath d='M4 1.7h4.7L12.8 6v8.3H4z'/%3E%3Cpath d='M8.6 1.7V6h4.2'/%3E%3C/svg%3E");
  position: relative;
  display: inline-flex;
  align-items: center;
  box-sizing: border-box;
  max-width: 100%;
  height: 20px;
  margin: 0 1px;
  padding: 0 7px 0 21px;
  border: 1px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-size: 12px;
  line-height: 18px;
  vertical-align: middle;
}
/* The file glyph stands where the quote mark used to, and yields to the close
   control on hover so removal stays where the shipped style put it. */
.dc-root [data-quote-preview]:has(> [data-quote-preview-text] [aria-hidden='true'])::before {
  content: '';
  position: absolute;
  left: 6px;
  top: 50%;
  width: 11px;
  height: 11px;
  margin-top: -5.5px;
  background-color: var(--dsw-alias-label-secondary, #8a93a3);
  -webkit-mask: var(--dc-quote-glyph) center / 11px 11px no-repeat;
  mask: var(--dc-quote-glyph) center / 11px 11px no-repeat;
  pointer-events: none;
  transition: opacity 120ms ease;
}
/* The shipped quote mark and its 16px box are replaced; the close mark inside
   the same button stays, so hover still offers removal. */
.dc-root [data-quote-preview]:has(> [data-quote-preview-text] [aria-hidden='true']) > :first-child {
  position: absolute;
  left: 4px;
  top: 50%;
  width: 14px;
  height: 14px;
  margin-top: -7px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-root [data-quote-preview]:has(> [data-quote-preview-text] [aria-hidden='true']) > :first-child > svg:first-child {
  display: none;
}
.dc-root [data-quote-preview]:has(> [data-quote-preview-text] [aria-hidden='true']) > [data-quote-preview-text] {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (hover: hover) {
  .dc-root [data-quote-preview]:has(> [data-quote-preview-text] [aria-hidden='true']):hover {
    border-color: var(--dsw-alias-border-l3, #3a4150);
    background: var(--dsw-alias-interactive-bg-hover, #ffffff14);
  }
  .dc-root [data-quote-preview]:has(> [data-quote-preview-text] [aria-hidden='true']):hover::before {
    opacity: 0;
  }
}
.dc-root [data-quote-preview]:has(> [data-quote-preview-text] [aria-hidden='true']):focus-within::before {
  opacity: 0;
}

/* ───────────────────────── Coder Settings ───────────────────────── */
/* The dialog is a two-pane settings surface: a dense list on the left and the
   editor of the selected entry on the right. It borrows the workbench's grey
   layers so it reads as part of the editor rather than a system dialog. */
.dc-set-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.55);
  backdrop-filter: blur(6px);
  animation: dc-set-fade 120ms ease-out;
}

@keyframes dc-set-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}

@keyframes dc-set-rise {
  from { opacity: 0; transform: translateY(6px) scale(0.995); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

.dc-set-dialog {
  display: flex;
  flex-direction: column;
  width: min(860px, 92vw);
  height: min(600px, 86vh);
  min-height: 420px;
  overflow: hidden;
  border: 0.5px solid var(--dsw-alias-border-l3, #3a4152);
  border-radius: var(--dsw-radius-md, 12px);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.35);
  animation: dc-set-rise 140ms ease-out;
}

.dc-set-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 18px 14px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}

.dc-set-heading {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}

.dc-set-heading h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.2px;
  color: var(--dsw-alias-label-primary, #e6e9ef);
}

.dc-set-heading p {
  margin: 3px 0 0;
  font-size: 12px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
}

.dc-set-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.dc-set-linkbtn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid transparent;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}
@media (hover: hover) {
  .dc-set-linkbtn:hover { background: var(--dsw-alias-bg-layer-3, #1e232b); color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-set-linkbtn:focus-visible,
.dc-set-iconbtn:focus-visible,
.dc-set-btn:focus-visible,
.dc-set-tab:focus-visible {
  outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: 1px;
}

.dc-set-iconbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 1px solid transparent;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  cursor: pointer;
}
@media (hover: hover) {
  .dc-set-iconbtn:hover { background: var(--dsw-alias-bg-layer-3, #1e232b); color: var(--dsw-alias-label-primary, #e6e9ef); }
}

.dc-set-tabs {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0 12px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}

.dc-set-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 11px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: color 120ms ease;
}
.dc-set-tab::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: -0.5px;
  height: 2px;
  border-radius: 2px;
  background: transparent;
  transition: background 140ms ease;
}
.dc-set-tab[data-active="true"] { color: var(--dsw-alias-label-primary, #e6e9ef); }
.dc-set-tab[data-active="true"]::after { background: var(--dsw-alias-state-business-primary, #4d6bfe); }
@media (hover: hover) {
  .dc-set-tab:hover { color: var(--dsw-alias-label-primary, #e6e9ef); }
}

.dc-set-tab-count {
  min-width: 16px;
  height: 16px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dc-set-tab[data-active="true"] .dc-set-tab-count {
  background: var(--dsw-alias-state-business-tertiary, #37373d);
  color: var(--dsw-alias-label-secondary, #8a93a3);
}

.dc-set-scope {
  padding-right: 6px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
  letter-spacing: 0.2px;
}

.dc-set-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.dc-set-notice {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 8px 14px 0;
  padding: 7px 10px;
  border: 0.5px solid var(--dsw-alias-border-l3, #3a4152);
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 12px;
}
.dc-set-notice[data-kind="error"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #f85149) 55%, transparent);
  color: var(--dsw-alias-state-error-primary, #f85149);
}
.dc-set-notice[data-kind="warn"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #e2c08d) 45%, transparent);
  color: var(--dsw-alias-state-warn-primary, #e2c08d);
}
.dc-set-notice > span { flex: 1 1 auto; min-width: 0; }
.dc-set-notice > button {
  border: 0;
  background: transparent;
  color: inherit;
  opacity: 0.7;
  cursor: pointer;
  padding: 0;
  display: inline-flex;
}
.dc-set-notice > button:hover { opacity: 1; }

.dc-set-skeleton {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 22px;
}
.dc-set-skeleton span {
  height: 34px;
  border-radius: 6px;
  background: linear-gradient(90deg, #ffffff08, #ffffff12, #ffffff08);
  background-size: 200% 100%;
  animation: dc-set-shimmer 1.2s ease-in-out infinite;
}
.dc-set-skeleton span:nth-child(1) { width: 72%; }
.dc-set-skeleton span:nth-child(2) { width: 88%; }
.dc-set-skeleton span:nth-child(3) { width: 54%; }
@keyframes dc-set-shimmer {
  from { background-position: 120% 0; }
  to { background-position: -20% 0; }
}

.dc-set-error {
  margin: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 30px;
  text-align: center;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-set-error strong { color: var(--dsw-alias-label-primary, #e6e9ef); font-size: 13px; }
.dc-set-error p { margin: 0; max-width: 420px; font-size: 12px; line-height: 1.6; }

.dc-set-split {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
}

.dc-set-list {
  flex: 0 0 288px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border-right: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}

.dc-set-list-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 12px 8px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
  letter-spacing: 0.3px;
  text-transform: uppercase;
}
.dc-set-list-head > span { flex: 1 1 auto; }

.dc-set-search {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  margin: 0 12px 8px;
  padding: 0 8px;
  border: 1px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-tertiary, #5a6373);
  transition: border-color 120ms ease;
}
.dc-set-search:focus-within { border-color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dc-set-search input {
  flex: 1 1 auto;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: inherit;
  font-size: 12px;
}
.dc-set-search input::-webkit-search-cancel-button { display: none; }
.dc-set-search input::placeholder { color: var(--dsw-alias-label-tertiary, #5a6373); }
.dc-set-search-clear {
  border: 0;
  background: transparent;
  color: inherit;
  padding: 0;
  display: inline-flex;
  cursor: pointer;
}

.dc-set-rows {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 0 8px 12px;
  scrollbar-width: thin;
}
.dc-set-rows::-webkit-scrollbar { width: 8px; }
.dc-set-rows::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-border-l3, #3a4152);
  border-radius: 4px;
  border: 2px solid transparent;
  background-clip: padding-box;
}

.dc-set-group { margin-top: 6px; }
.dc-set-group-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 6px 6px 4px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 11px;
  font-weight: 600;
}
.dc-set-group-hint {
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-weight: 400;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dc-set-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-height: 42px;
  margin-bottom: 2px;
  padding: 0 4px 0 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  text-align: left;
}
.dc-set-row::before {
  content: '';
  position: absolute;
  left: 0;
  top: 7px;
  bottom: 7px;
  width: 2px;
  border-radius: 2px;
  background: transparent;
}
.dc-set-row[data-active="true"] { background: var(--dsw-alias-bg-layer-2, #161a20); }
.dc-set-row[data-active="true"]::before { background: var(--dsw-alias-state-business-primary, #4d6bfe); }

.dc-set-row-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  height: 42px;
  padding: 0 6px 0 10px;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}
.dc-set-row-single {
  padding: 0 10px;
  cursor: pointer;
  background: transparent;
}
.dc-set-row-single:hover { background: var(--dsw-alias-interactive-bg-hover, #ffffff0d); }
.dc-set-row-single[data-active="true"]:hover { background: var(--dsw-alias-bg-layer-2, #161a20); }

.dc-set-row-text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dc-set-row-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-size: 13px;
}
.dc-set-row-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
}
.dc-set-row-action {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  cursor: pointer;
  opacity: 0;
  transition: opacity 120ms ease, background 120ms ease, color 120ms ease;
}
.dc-set-row:hover .dc-set-row-action,
.dc-set-row[data-active="true"] .dc-set-row-action { opacity: 1; }
.dc-set-row-action:hover { background: var(--dsw-alias-interactive-bg-hover, #ffffff14); color: var(--dsw-alias-label-primary, #e6e9ef); }

.dc-set-dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--dsw-alias-label-tertiary, #5a6373);
  box-shadow: 0 0 0 3px transparent;
}
.dc-set-dot[data-state="on"] {
  background: var(--dsw-alias-state-success-primary, #73c991);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-success-primary, #73c991) 18%, transparent);
}
.dc-set-dot[data-state="error"] {
  background: var(--dsw-alias-state-error-primary, #f85149);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-error-primary, #f85149) 18%, transparent);
}
.dc-set-dot[data-state="busy"] {
  background: var(--dsw-alias-state-warn-primary, #e2c08d);
  animation: dc-set-pulse 900ms ease-in-out infinite;
}
@keyframes dc-set-pulse {
  0%, 100% { opacity: 0.4; }
  50% { opacity: 1; }
}

.dc-set-badge {
  flex: 0 0 auto;
  padding: 1px 6px;
  border: 0.5px solid var(--dsw-alias-border-l3, #3a4152);
  border-radius: 999px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 10px;
  letter-spacing: 0.2px;
  white-space: nowrap;
}
.dc-set-badge[data-tone="writable"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 45%, transparent);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dc-set-lock {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 10px;
}

.dc-set-editor {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}

.dc-set-editor-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 18px 10px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-set-editor-head strong {
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dc-set-form {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 0 18px 16px;
  scrollbar-width: thin;
}
.dc-set-form::-webkit-scrollbar { width: 8px; }
.dc-set-form::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-border-l3, #3a4152);
  border-radius: 4px;
  border: 2px solid transparent;
  background-clip: padding-box;
}

.dc-set-field { display: flex; flex-direction: column; gap: 5px; }
.dc-set-field-label {
  display: flex;
  align-items: baseline;
  gap: 6px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 11px;
  letter-spacing: 0.2px;
}
.dc-set-field-hint { color: var(--dsw-alias-label-tertiary, #5a6373); font-size: 10px; }

.dc-set-input {
  height: 30px;
  padding: 0 9px;
  border: 1px solid var(--dsw-alias-border-l2, #2b2b2b);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: inherit;
  font-size: 12px;
  outline: none;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.dc-set-input[data-mono="true"] { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.dc-set-input:focus { border-color: var(--dsw-alias-state-business-primary, #4d6bfe); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 22%, transparent); }
.dc-set-input:disabled { opacity: 0.55; cursor: not-allowed; }
.dc-set-input::placeholder { color: var(--dsw-alias-label-tertiary, #5a6373); }

.dc-set-textarea {
  width: 100%;
  padding: 8px 9px;
  border: 1px solid var(--dsw-alias-border-l2, #2b2b2b);
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.6;
  resize: vertical;
  outline: none;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.dc-set-textarea[data-mono="true"] { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.55; }
.dc-set-textarea:focus { border-color: var(--dsw-alias-state-business-primary, #4d6bfe); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 22%, transparent); }
.dc-set-textarea[readonly] { color: var(--dsw-alias-label-secondary, #8a93a3); background: var(--dsw-alias-bg-layer-1, #0f1115); }

.dc-set-segmented {
  display: inline-flex;
  padding: 2px;
  gap: 2px;
  border: 1px solid var(--dsw-alias-border-l2, #2b2b2b);
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
  width: fit-content;
}
.dc-set-segmented button {
  height: 24px;
  padding: 0 12px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}
.dc-set-segmented button[data-active="true"] {
  background: var(--dsw-alias-bg-layer-3, #202020);
  color: var(--dsw-alias-label-primary, #e6e9ef);
  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3, #454545);
}

.dc-set-check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 12px;
  cursor: pointer;
}
.dc-set-check input { accent-color: var(--dsw-alias-state-business-primary, #4d6bfe); }

.dc-set-footer {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 10px 18px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}

.dc-set-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 27px;
  padding: 0 11px;
  border: 1px solid var(--dsw-alias-border-l3, #454545);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}
@media (hover: hover) {
  .dc-set-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, #ffffff14); color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-set-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.dc-set-btn[data-primary="true"] {
  border-color: transparent;
  background: var(--dsw-alias-button-primary-fill, #4d6bfe);
  color: var(--dsw-alias-label-primary-foreground, #fff);
}
@media (hover: hover) {
  .dc-set-btn[data-primary="true"]:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, #3f5ae0); color: #fff; }
}
.dc-set-btn[data-danger="true"] { color: var(--dsw-alias-state-error-primary, #f85149); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #f85149) 40%, transparent); }
@media (hover: hover) {
  .dc-set-btn[data-danger="true"]:hover:not(:disabled) {
    background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #f85149) 14%, transparent);
    color: var(--dsw-alias-state-error-primary, #f85149);
  }
}

.dc-set-dirty {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--dsw-alias-state-warn-primary, #e2c08d);
  font-size: 11px;
}
.dc-set-dirty::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: currentColor;
}

.dc-set-probe {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-state-error-primary, #f85149);
  font-size: 11px;
}
.dc-set-probe[data-ok="true"] { color: var(--dsw-alias-state-success-primary, #73c991); }

.dc-set-warn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-state-warn-primary, #e2c08d);
  font-size: 11px;
}

.dc-set-hint {
  margin: 0;
  color: var(--dsw-alias-label-tertiary, #6d7686);
  font-size: 12px;
  line-height: 1.5;
}

.dc-set-confirm {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 18px;
  border-top: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-error-primary, #f85149) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #f85149) 8%, transparent);
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 12px;
}
.dc-set-confirm > span { flex: 1 1 auto; min-width: 0; }

.dc-set-empty {
  margin: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 34px 26px;
  text-align: center;
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-set-empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 42px;
  height: 42px;
  margin-bottom: 2px;
  border: 1px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 12px;
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 8%, transparent);
}
.dc-set-empty strong { color: var(--dsw-alias-label-primary, #e6e9ef); font-size: 13px; }
.dc-set-empty p { margin: 0 0 6px; max-width: 320px; font-size: 12px; line-height: 1.65; }

/* Catalog browser: a switch above the two panes, and the detail facts. */
.dc-set-pane {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.dc-set-pane > .dc-set-split { flex: 1 1 auto; min-height: 0; }

.dc-set-switch {
  flex: 0 0 auto;
  display: flex;
  gap: 2px;
  padding: 8px 12px 0;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}
.dc-set-switch button {
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: color 120ms ease, border-color 120ms ease;
}
.dc-set-switch button[data-active="true"] {
  color: var(--dsw-alias-label-primary, #e6e9ef);
  border-bottom-color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
@media (hover: hover) {
  .dc-set-switch button:hover { color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-set-switch button:focus-visible {
  outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: -2px;
}

.dc-set-source {
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 10px;
  letter-spacing: 0.2px;
  text-transform: none;
}

.dc-set-more {
  width: calc(100% - 8px);
  margin: 6px 4px 2px;
  justify-content: center;
}

.dc-set-market-desc {
  margin: 0;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 12px;
  line-height: 1.7;
}

.dc-set-kv {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 9px 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
}
.dc-set-kv code {
  display: block;
  overflow-x: auto;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
}

.dc-set-envlist {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.dc-set-envlist li {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
}
.dc-set-envdesc {
  min-width: 0;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
}

.dc-set-badge[data-tone="installed"] {
  margin-left: 6px;
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #73c991) 48%, transparent);
  color: var(--dsw-alias-state-success-primary, #73c991);
}
.dc-set-badge[data-tone="warn"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #e2c08d) 48%, transparent);
  color: var(--dsw-alias-state-warn-primary, #e2c08d);
}

/* Docked variant: the panel fills the editor column. */
.dc-set-dialog[data-docked="true"] {
  width: 100%;
  height: 100%;
  min-height: 0;
  max-width: none;
  max-height: none;
  border: 0;
  border-radius: 0;
  box-shadow: none;
  animation: none;
}

.dc-editor-host { position: relative; flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.dc-set-host {
  position: absolute;
  inset: 0;
  /* Above the editor's own overlays (diff, search, menus), below the toast. */
  z-index: 45;
  display: flex;
  min-width: 0;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}

/* ── Shell: vertical navigation rail + one page ── */
.dc-set-shell {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}

.dc-set-nav {
  flex: 0 0 232px;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-right: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-2, #161a20);
}

.dc-set-nav-head {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 16px 14px 10px;
}
.dc-set-nav-avatar {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 32%, transparent);
  border-radius: 50%;
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 14%, transparent);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dc-set-nav-title { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dc-set-nav-title strong { color: var(--dsw-alias-label-primary, #e6e9ef); font-size: 13px; font-weight: 600; }
.dc-set-nav-title span { color: var(--dsw-alias-label-tertiary, #5a6373); font-size: 11px; }

.dc-set-nav-search { flex: 0 0 auto; padding: 0 10px 6px; }
.dc-set-nav-search .dc-set-search { margin: 0; }

.dc-set-nav-list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 0 8px 12px;
  scrollbar-width: thin;
}
.dc-set-nav-group { margin-top: 8px; }
.dc-set-nav-caption {
  display: block;
  padding: 4px 8px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 10px;
  letter-spacing: 0.6px;
  text-transform: uppercase;
}
.dc-set-nav-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 31px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 12.5px;
  text-align: left;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}
@media (hover: hover) {
  .dc-set-nav-item:hover { background: var(--dsw-alias-interactive-bg-hover, #ffffff0d); color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-set-nav-item[data-active="true"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 30%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 14%, transparent);
  color: var(--dsw-alias-label-primary, #e6e9ef);
}
.dc-set-nav-item:focus-visible {
  outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: 1px;
}
.dc-set-nav-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dc-set-nav-count {
  flex: 0 0 auto;
  min-width: 16px;
  height: 16px;
  padding: 0 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: var(--dsw-alias-interactive-bg-hover, #ffffff14);
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dc-set-nav-empty { margin: 0; padding: 10px 8px; color: var(--dsw-alias-label-tertiary, #5a6373); font-size: 11px; }

.dc-set-nav-foot {
  flex: 0 0 auto;
  padding: 8px 10px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}

.dc-set-content {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}
.dc-set-close {
  position: absolute;
  top: 12px;
  right: 14px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  cursor: pointer;
}
@media (hover: hover) {
  .dc-set-close:hover { background: var(--dsw-alias-interactive-bg-hover, #ffffff14); color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-set-close:focus-visible { outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }

/* ── One settings page ── */
.dc-set-page {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 22px 28px 24px;
  scrollbar-width: thin;
}
.dc-set-page::-webkit-scrollbar { width: 8px; }
.dc-set-page::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-border-l3, #3a4152);
  border-radius: 4px;
  border: 2px solid transparent;
  background-clip: padding-box;
}
.dc-set-page-head {
  flex: 0 0 auto;
  display: flex;
  align-items: flex-start;
  gap: 16px;
  padding-right: 26px;
}
.dc-set-page-head h3 {
  margin: 0;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-size: 17px;
  font-weight: 600;
  letter-spacing: 0.2px;
}
.dc-set-page-head p {
  margin: 5px 0 0;
  max-width: 600px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 12px;
  line-height: 1.65;
}
.dc-set-page-actions { margin-left: auto; display: flex; align-items: center; gap: 8px; }

.dc-set-toolbar { flex: 0 0 auto; display: flex; align-items: center; gap: 10px; }
.dc-set-toolbar .dc-set-search { flex: 0 1 320px; margin: 0; }
.dc-set-toolbar-hint {
  margin-left: auto;
  padding-right: 26px;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
  white-space: nowrap;
}

/* Market page: catalog tabs, filter chips and a card grid. */
.dc-set-market-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 14px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  padding-bottom: 6px;
}
.dc-set-market-tabs { display: flex; gap: 16px; }
.dc-set-market-tabs button {
  height: 28px;
  padding: 0 1px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 12.5px;
  cursor: pointer;
  transition: color 120ms ease, border-color 120ms ease;
}
@media (hover: hover) {
  .dc-set-market-tabs button:hover { color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-set-market-tabs button[data-active="true"] {
  color: var(--dsw-alias-label-primary, #e6e9ef);
  border-bottom-color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dc-set-market-tabs button:focus-visible {
  outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: -2px;
}
.dc-set-market-toolbar .dc-set-search {
  flex: 0 1 300px;
  margin: 0 0 0 auto;
}

/* Installed-extensions manager: one wide row per skill or MCP server. */
.dc-set-manage-list {
  flex: 0 0 auto;
  overflow: hidden;
}
.dc-set-manage-row {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 11px 14px;
  border-top: 0.5px solid var(--dsw-alias-border-l2, #262b33);
}
.dc-set-manage-row:first-child { border-top: 0; }
.dc-set-manage-icon {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  color: var(--dsw-alias-label-secondary, #8a93a3);
}
.dc-set-manage-icon[data-kind="skill"] { color: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dc-set-manage-body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dc-set-manage-name {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-size: 12.5px;
  font-weight: 600;
}
.dc-set-manage-src {
  flex: 0 0 auto;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-3, #1e232b);
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 10px;
  font-style: normal;
  font-weight: 500;
}
.dc-set-manage-desc {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11.5px;
}

.dc-set-chips { flex: 0 0 auto; display: flex; flex-wrap: wrap; gap: 6px; }
.dc-set-chip {
  height: 24px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 12px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
}
@media (hover: hover) {
  .dc-set-chip:hover { color: var(--dsw-alias-label-primary, #e6e9ef); border-color: var(--dsw-alias-border-l3, #3a4152); }
}
.dc-set-chip[data-active="true"] {
  border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 14%, transparent);
  color: var(--dsw-alias-label-primary, #e6e9ef);
}
.dc-set-chip:focus-visible { outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 1px; }

.dc-set-market-grid {
  flex: 0 0 auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(272px, 1fr));
  gap: 10px;
}
.dc-set-mcard {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
  transition: border-color 120ms ease, background 120ms ease;
}
@media (hover: hover) {
  .dc-set-mcard:hover { border-color: var(--dsw-alias-border-l3, #3a4152); }
}
.dc-set-mcard-icon {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border-radius: 7px;
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  background: var(--dsw-alias-bg-layer-1, #0f1115);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.dc-set-mcard-icon[data-kind="skill"] { color: #c8a2ff; }
.dc-set-mcard-body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.dc-set-mcard-title {
  align-self: flex-start;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 600;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
@media (hover: hover) {
  .dc-set-mcard-title:hover { color: var(--dsw-alias-state-business-primary, #4d6bfe); }
}
.dc-set-mcard-title:focus-visible { outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }
.dc-set-mcard-desc {
  margin: 0;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11.5px;
  line-height: 1.55;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.dc-set-mcard-meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 10.5px;
}
.dc-set-mcard > .dc-set-btn {
  flex: 0 0 auto;
  height: 24px;
  padding: 0 10px;
  font-size: 11px;
}
.dc-set-market-note {
  margin: 2px 0 0;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
}

.dc-set-card {
  flex: 0 0 auto;
  border: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2, #161a20);
  overflow: hidden;
}
.dc-set-card-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 9px 12px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2, #262b33);
  color: var(--dsw-alias-label-secondary, #8a93a3);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.2px;
}
.dc-set-card-head .dc-set-field-hint { margin-left: auto; }
.dc-set-card-pad { display: flex; flex-direction: column; gap: 12px; padding: 12px; }
.dc-set-card .dc-set-rows { padding: 4px; }
.dc-set-list-empty { margin: 0; padding: 22px 12px; text-align: center; color: var(--dsw-alias-label-tertiary, #5a6373); font-size: 12px; }
.dc-set-empty-actions { display: flex; gap: 8px; }

.dc-set-page .dc-set-form { overflow: visible; flex: 0 0 auto; padding: 0; }

.dc-set-subpage { flex: 0 0 auto; display: flex; flex-direction: column; }
.dc-set-subhead { display: flex; align-items: center; gap: 8px; padding: 0 0 12px; }
.dc-set-subhead-text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dc-set-subhead-text strong {
  color: var(--dsw-alias-label-primary, #e6e9ef);
  font-size: 14px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dc-set-subhead-text span {
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dc-set-subpage .dc-set-footer {
  position: sticky;
  bottom: -24px;
  margin: 12px -28px -24px;
  padding: 10px 28px;
  background: var(--dsw-alias-bg-layer-1, #0f1115);
}
.dc-set-subpage .dc-set-confirm { position: sticky; bottom: 0; margin: 0 -28px -24px; }

.dc-set-row-meta {
  flex: 0 0 auto;
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary, #5a6373);
  font-size: 11px;
}
@media (hover: hover) {
  .dc-set-row:hover { background: var(--dsw-alias-interactive-bg-hover, #ffffff0d); }
}
.dc-set-row { min-height: 44px; }
.dc-set-row-main { height: 44px; }

.dc-set-toggle {
  position: relative;
  flex: 0 0 auto;
  width: 26px;
  height: 14px;
  margin-right: 6px;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: var(--dsw-alias-border-l3, #3a4152);
  cursor: pointer;
  transition: background 120ms ease;
}
.dc-set-toggle[data-on="true"] { background: var(--dsw-alias-state-business-primary, #4d6bfe); }
.dc-set-toggle:disabled { opacity: 0.5; cursor: not-allowed; }
.dc-set-toggle-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #fff;
  transition: transform 120ms ease;
}
.dc-set-toggle[data-on="true"] .dc-set-toggle-knob { transform: translateX(12px); }
.dc-set-toggle:focus-visible { outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe); outline-offset: 2px; }

.dc-set-back {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin-right: 2px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #8a93a3);
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease;
}
@media (hover: hover) {
  .dc-set-back:hover { background: var(--dsw-alias-interactive-bg-hover, #ffffff14); color: var(--dsw-alias-label-primary, #e6e9ef); }
}
.dc-set-back:focus-visible {
  outline: 1px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: 1px;
}

@media (max-width: 720px) {
  .dc-set-backdrop { padding: 0; }
  .dc-set-dialog { width: 100vw; height: 100vh; max-height: none; border-radius: 0; border: 0; }
  .dc-set-list { flex-basis: 220px; }
  .dc-set-nav { flex-basis: 196px; }
  .dc-set-market-grid { grid-template-columns: 1fr; }
  .dc-set-market-toolbar { flex-wrap: wrap; }
  .dc-set-market-toolbar .dc-set-search { flex: 1 1 100%; margin: 0; }
  .dc-set-page { padding: 18px 16px 20px; }
  .dc-set-subpage .dc-set-footer { margin: 12px -16px -20px; padding: 10px 16px; bottom: -20px; }
}
`

/** Attribute marking the workbench's own stylesheet element. */
const ATTR = 'data-dsh-coder-workbench'

/** Install the workbench stylesheet once per document. */
export function installStyles(): void {
  if (document.querySelector(`style[${ATTR}]`) !== null) return
  const style = document.createElement('style')
  style.setAttribute(ATTR, '')
  style.textContent = CSS
  document.head.append(style)
}
