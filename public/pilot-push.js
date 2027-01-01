self.addEventListener('push',event=>event.waitUntil(self.registration.showNotification('Life OS',{body:'Time to check in.',icon:'./gai-192.png'})));
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil(self.clients.openWindow(self.registration.scope));
});
