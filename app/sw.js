// Shows alerts and opens Last Bike Standing when one is tapped. It caches nothing, so the site is always the latest version.
addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({type: 'window', includeUncontrolled: true}).then(l => l.length ? l[0].focus() : clients.openWindow('./')));
});
