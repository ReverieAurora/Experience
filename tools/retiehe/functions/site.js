serve(async () => json({ ...SITE, platform: '热铁盒', oauth: true, ...await identity() }));
