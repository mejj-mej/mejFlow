import React from 'react';

/** Keeps one broken page (or one that failed to download) from blanking the whole app. */
export default class PageGuard extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section className="panel" role="alert"><h2>This page didn’t load</h2><p>Everything you already saved is safe. Check your connection, then reload.</p><button onClick={() => window.location.reload()}>Reload</button></section>;
  }
}
