// SPDX-License-Identifier: AGPL-3.0-only
// The tutorial on the start screen. Until a person presses Play, there is only a picture from marginQDA itself, and nobody else is contacted.
// video.html holds the player, and the ID of the video.
(function () {
  'use strict';
  var home = document.getElementById('home'), play = document.getElementById('video-play'), msg = document.getElementById('video-msg'), frame = null;
  play.addEventListener('click', function () {
    msg.textContent = '';
    if (!navigator.onLine) { setTimeout(function () { msg.textContent = 'You need the internet to watch this video.'; }, 50); return; }
    frame = document.createElement('iframe');
    frame.title = 'marginQDA tutorial video';
    frame.allow = 'autoplay; fullscreen; encrypted-media; picture-in-picture';
    frame.src = 'video.html';
    play.hidden = true;
    play.after(frame);
    frame.focus();
  });
  // Away from the start screen, the video stops and the picture is back.
  new MutationObserver(function () {
    if (!home.hidden) return;
    msg.textContent = '';
    if (frame) { frame.remove(); frame = null; play.hidden = false; }
  }).observe(home, { attributes: true, attributeFilter: ['hidden'] });
})();
