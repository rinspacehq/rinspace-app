export const writerStyles = `
  html[data-rinspace-app-writer] header.rin-topbar-shell {
    display: none;
  }

  html[data-rinspace-writer-pane] .markdown-writer-shell {
    display: block;
    height: auto;
    max-height: none;
    min-height: calc(100dvh - 2px);
    overflow: visible;
    padding: 0;
    background: var(--rin-surface, Canvas);
  }

  html[data-rinspace-app-writer="guest"][data-rinspace-writer-pane] .markdown-writer-shell {
    visibility: hidden;
  }

  html[data-rinspace-writer-pane="write"] .markdown-writer-publish-bar,
  html[data-rinspace-writer-pane="settings"] .writer-title-field,
  html[data-rinspace-writer-pane="settings"] .markdown-writer-frame {
    display: none;
  }

  html[data-rinspace-writer-pane="write"] .markdown-writer-frame {
    height: auto;
    max-height: none;
    margin: 0;
    border: 0;
    border-radius: 0;
    box-shadow: none;
    filter: none;
    background: transparent;
  }

  html[data-rinspace-writer-pane="write"] {
    --rinspace-writer-title-placeholder: 'Article title';
    --rinspace-writer-body-placeholder: 'Press Enter to write the body';
    scroll-padding-block-end: calc(65px + var(--rinspace-writer-viewport-bottom, 0px));
  }

  html[lang|="zh"][data-rinspace-writer-pane="write"] {
    --rinspace-writer-title-placeholder: '输入标题';
    --rinspace-writer-body-placeholder: '回车开始写正文';
  }

  html[data-rinspace-writer-pane="write"] .markdown-writer-frame .milkdown-editor-host {
    height: auto;
    overflow: visible;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }

  html[data-rinspace-writer-pane="write"] .markdown-writer-frame .milkdown .ProseMirror {
    min-height: max(160px, calc(100dvh - 56px));
    max-width: none;
    padding: 22px 18px calc(62px + var(--rinspace-writer-viewport-bottom, 0px));
    scroll-margin-block-end: 64px;
  }

  html[data-rinspace-writer-pane="write"] .markdown-writer-frame .milkdown .ProseMirror > :first-child {
    margin-top: 0;
  }

  html[data-rinspace-writer-pane="write"] .markdown-writer-frame .milkdown .ProseMirror > h1 {
    margin: 0 0 16px;
    font-family: var(--rin-font-ui);
    font-size: 25px;
    font-weight: 650;
    line-height: 1.35;
  }

  html[data-rinspace-writer-pane="write"] .ProseMirror:not(:has(> h1)) > p:only-of-type:has(> br.ProseMirror-trailingBreak:only-child)::before {
    position: absolute;
    pointer-events: none;
    color: var(--rin-ink-muted, #526477);
    font-family: var(--rin-font-ui);
    font-size: 25px;
    font-weight: 650;
    content: var(--rinspace-writer-title-placeholder);
  }

  html[data-rinspace-writer-pane="write"] .ProseMirror > h1:last-child::after {
    display: block;
    padding-top: 10px;
    pointer-events: none;
    color: var(--rin-ink-muted, #526477);
    font-family: var(--rin-font-ui);
    font-size: 14px;
    font-weight: 400;
    content: var(--rinspace-writer-body-placeholder);
  }

  html[data-rinspace-writer-pane="write"] .markdown-writer-frame .milkdown {
    border-radius: 0;
    min-height: 0;
  }

  html[data-rinspace-writer-pane="write"] .markdown-writer-frame .milkdown-top-bar {
    position: fixed;
    z-index: 15;
    inset: auto 0 var(--rinspace-writer-viewport-bottom, 0px);
    min-height: 48px;
    padding: 0 8px;
    border-top: 1px solid var(--rin-border, #d4dee7);
    border-bottom: 0;
  }

  html[data-rinspace-writer-pane="write"] .milkdown-top-bar .top-bar-inner {
    flex: 1 1 auto;
    min-width: 0;
    max-width: none;
    flex-wrap: nowrap;
    overflow-x: auto;
    overscroll-behavior-inline: contain;
    scrollbar-width: thin;
  }

  html[data-rinspace-writer-pane="write"] .milkdown-top-bar .top-bar-item,
  html[data-rinspace-writer-pane="write"] .milkdown-top-bar .top-bar-heading-button {
    flex: 0 0 auto;
    min-height: 44px;
    min-width: 44px;
  }

  html[data-rinspace-writer-pane="write"] .milkdown-top-bar .top-bar-heading-dropdown {
    position: fixed;
    top: auto;
    left: 10px;
    bottom: calc(50px + var(--rinspace-writer-viewport-bottom, 0px));
    max-height: min(280px, 56dvh);
    overflow-y: auto;
  }

  html[data-rinspace-writer-pane="write"] .milkdown-top-bar .markdown-editor-fullscreen-toggle {
    display: none;
  }

  html[data-rinspace-writer-pane="settings"] .markdown-writer-publish-bar {
    margin: 0;
    padding: 18px;
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }

  html[data-rinspace-writer-pane="settings"] .writer-save-button {
    min-height: 44px;
  }
`;
