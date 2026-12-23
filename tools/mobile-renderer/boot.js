// 手机端 3D 实时渲染引导脚本：复用桌面端 model3d.ts（已打包成 PetModelBundle），
// 接收 Flutter 通过 SteveLive.apply(payload) 下发的状态/装备/办公模式，逐帧渲染。
// payload = {
//   state: { id, durationMs, updatedAt },
//   equipment: { mainHand: string|null, offhand: string|null, armor: Array<{id}|null> },
//   office: boolean,
//   background: string
// }
(function () {
  'use strict';
  var host = window.SteveHost && typeof window.SteveHost.postMessage === 'function' ? window.SteveHost : null;
  function post(msg) {
    if (!host) return;
    try { host.postMessage(JSON.stringify(msg)); } catch (_) { /* 通道断了就算了 */ }
  }
  window.addEventListener('error', function (event) {
    post({ type: 'error', message: String((event && event.message) || (event && event.error) || 'error') });
  });
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason;
    post({ type: 'error', message: String((reason && reason.message) || reason || 'rejection') });
  });

  var canvas = document.getElementById('stage');
  var model = null;
  try {
    model = new PetModelBundle.PetModel(canvas);
  } catch (error) {
    post({ type: 'error', message: 'init: ' + String((error && error.message) || error) });
    return;
  }

  var last = {
    stateKey: '',
    actionItem: '__unset__',
    mainHand: '__unset__',
    offhand: '__unset__',
    armorKey: '__unset__',
    office: null,
    sizeKey: ''
  };

  function resize() {
    var width = canvas.clientWidth || window.innerWidth || 176;
    var height = canvas.clientHeight || window.innerHeight || 176;
    var ratio = Math.min(window.devicePixelRatio || 1, 2.5);
    var key = width + 'x' + height + '@' + ratio;
    if (key === last.sizeKey) return;
    last.sizeKey = key;
    model.resize(width, height, ratio);
  }

  function apply(payload) {
    if (!payload) return;
    if (typeof payload.background === 'string' && payload.background) {
      document.body.style.background = payload.background;
      document.documentElement.style.background = payload.background;
    }
    if (typeof payload.office === 'boolean' && payload.office !== last.office) {
      last.office = payload.office;
      model.setHeadOnly(payload.office);
    }
    var equipment = payload.equipment || {};
    var mainHand = equipment.mainHand || null;
    if (mainHand !== last.mainHand) {
      last.mainHand = mainHand;
      model.setHeldItem(mainHand);
    }
    var offhand = equipment.offhand || null;
    if (offhand !== last.offhand) {
      last.offhand = offhand;
      model.setOffhandItem(offhand);
    }
    var armor = Array.isArray(equipment.armor) ? equipment.armor : [];
    var armorIds = [0, 1, 2, 3].map(function (index) {
      var stack = armor[index];
      return stack && stack.id ? stack.id : '';
    });
    var armorKey = armorIds.join('|');
    if (armorKey !== last.armorKey) {
      last.armorKey = armorKey;
      model.setArmor(armorIds.map(function (id) {
        return id ? { id: id, count: 1 } : null;
      }));
    }
    var state = payload.state || {};
    var id = typeof state.id === 'string' && state.id ? state.id : 'idle';
    var duration = typeof state.durationMs === 'number' && state.durationMs > 0 ? state.durationMs : 0;
    // 动作期间临时举着的物品（吃苹果时的 apple、挖矿时的钻石镐…），优先级高于主手装备。
    var actionItem = typeof state.itemId === 'string' && state.itemId ? state.itemId : null;
    if (actionItem !== last.actionItem) {
      last.actionItem = actionItem;
      model.setActionItem(actionItem);
    }
    var key = id + '|' + duration + '|' + (state.updatedAt || 0);
    if (key !== last.stateKey) {
      last.stateKey = key;
      model.setState(id, performance.now(), duration || undefined);
    }
  }

  window.SteveLive = { apply: apply };

  resize();
  window.addEventListener('resize', resize);
  if (typeof ResizeObserver === 'function') {
    try { new ResizeObserver(resize).observe(canvas); } catch (_) { /* 老 WebView 没有 ResizeObserver */ }
  }

  function frame(now) {
    try {
      model.update(now);
    } catch (error) {
      post({ type: 'error', message: 'frame: ' + String((error && error.message) || error) });
      return;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  post({ type: 'ready' });
})();