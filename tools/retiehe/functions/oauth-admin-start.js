serve(() => startOAuth('admin', safeNext(req.query?.next, '/admin/')));
