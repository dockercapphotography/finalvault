// A steady beat. A page behind Lightroom gets its own timers slowed down to
// one a minute; a worker's are left alone.
setInterval(() => self.postMessage(0), 500)
