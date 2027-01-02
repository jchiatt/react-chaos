// The signup example has two guides. Whoever tries a deploy there (the page
// shows that box when its address has `deploy`) is led to the one about it.
if (new URLSearchParams(location.search).has('deploy')) {
  const guide = document.querySelector('.react-chaos-back a[href^="/docs/"]');
  guide.href = '/docs/old-tab';
  guide.textContent = 'Read the guide: Old tabs';
}
