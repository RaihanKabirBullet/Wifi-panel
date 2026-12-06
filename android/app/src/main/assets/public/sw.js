/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "93ae562a0d150605064b64c8711c5a8b"
  }, {
    "url": "pwa-512x512.png",
    "revision": "1d9c16ef12d30290c884ead99d92ae7b"
  }, {
    "url": "pwa-192x192.png",
    "revision": "0569749333293f08c0a89546e1401892"
  }, {
    "url": "index.html",
    "revision": "d4c7a4e4855d5f75497eec8d94123987"
  }, {
    "url": "icon.svg",
    "revision": "698b558496f83cbdd86bcf622544104a"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "dcfc97cc134d2f38326489664b213a99"
  }, {
    "url": "assets/index-xqPwQ1bt.js",
    "revision": null
  }, {
    "url": "assets/index-n76xW0dR.css",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261206-145314_96a8adaf.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261206-144311_acf0600a.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261206-143819_8b11789d.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261206-135417_e33f3475.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261206-135117_f39db3dc.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "dcfc97cc134d2f38326489664b213a99"
  }, {
    "url": "icon.svg",
    "revision": "698b558496f83cbdd86bcf622544104a"
  }, {
    "url": "pwa-192x192.png",
    "revision": "0569749333293f08c0a89546e1401892"
  }, {
    "url": "pwa-512x512.png",
    "revision": "1d9c16ef12d30290c884ead99d92ae7b"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "93ae562a0d150605064b64c8711c5a8b"
  }, {
    "url": "manifest.webmanifest",
    "revision": "756bb72e878c31e9f1fe81faa9d2d4eb"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
