// Resolve paid features in the worker. Video pages only receive feature flags.
(() => {
  async function state() {
    const [account, preferences, preview] = await Promise.all([
      sidePDFAccount.status(),
      videoNotebooks.get('video-settings-v1'),
      videoNotebooks.get('pro-testing-v1'),
    ]);
    const testingAvailable = globalThis.SIDEPDF_PRO_TEST_CONTROLS === true;
    const testing = testingAvailable ? preview?.enabled === true : globalThis.SIDEPDF_PRO_TEST_MODE === true;
    const pro = testing || account.pro === true;
    const features = {
      videoNotes: (preferences?.features?.videoNotes ?? preferences?.enabled) !== false,
      editableProjects: !pro || preferences?.features?.editableProjects !== false,
      toolbarThemes: preferences?.features?.toolbarThemes !== false,
      pageLayouts: !pro || preferences?.features?.pageLayouts !== false,
      sharedNotebooks: !pro || preferences?.features?.sharedNotebooks !== false,
    };
    return { pro, testing, testingAvailable, features, enabled: features.videoNotes };
  }
  async function setTesting(enabled) {
    if (globalThis.SIDEPDF_PRO_TEST_CONTROLS !== true || typeof enabled !== 'boolean') throw Error('Testing controls unavailable');
    await videoNotebooks.change('pro-testing-v1',()=>({id:'pro-testing-v1',enabled}));
    return state();
  }
  async function setEnabled(enabled, feature = 'videoNotes') {
    if (!['videoNotes','editableProjects','sharedNotebooks','pageLayouts','toolbarThemes'].includes(feature)) throw Error('Unknown Pro feature');
    if (typeof enabled !== 'boolean') throw Error('Invalid setting');
    const access = await state();
    if (enabled && !['toolbarThemes','videoNotes'].includes(feature) && !access.pro) return { ...access, requiresPro: true };
    await videoNotebooks.change('video-settings-v1', old => ({ ...old, id:'video-settings-v1', features:{...old?.features, [feature]:enabled} }));
    return state();
  }
  globalThis.sidePDFPro = { state, setEnabled, setTesting };
})();
