$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Diagnostics;
using System.Collections.Generic;

public class PetAudio {
  [DllImport("ole32.dll")] static extern int CoInitializeEx(IntPtr p, int flags);
  [DllImport("ole32.dll")] static extern int CoCreateInstance(ref Guid clsid, IntPtr outer, int ctx, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object obj);
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PROPVARIANT pv);

  [StructLayout(LayoutKind.Sequential)] public struct PROPVARIANT {
    public ushort vt; public ushort r1; public ushort r2; public ushort r3; public IntPtr p;
  }
  [StructLayout(LayoutKind.Sequential)] public struct PROPERTYKEY { public Guid fmtid; public int pid; }

  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int stateMask, out IMMDeviceCollection devices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
    int GetDevice(string id, out IMMDevice device);
    int RegisterEndpointNotificationCallback(IntPtr client);
    int UnregisterEndpointNotificationCallback(IntPtr client);
  }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { int GetCount(out int count); int Item(int index, out IMMDevice device); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr props, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
    int OpenPropertyStore(int access, out IPropertyStore store);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetState(out int state);
  }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    int GetCount(out int count);
    int GetAt(int index, out PROPERTYKEY key);
    int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
    int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);
    int Commit();
  }
  [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr notify);
    int UnregisterControlChangeNotify(IntPtr notify);
    int GetChannelCount(out uint count);
    int SetMasterVolumeLevel(float level, ref Guid ctx);
    int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
    int GetMasterVolumeLevel(out float level);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint channel, float level, ref Guid ctx);
    int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid ctx);
    int GetChannelVolumeLevel(uint channel, out float level);
    int GetChannelVolumeLevelScalar(uint channel, out float level);
    int SetMute(bool mute, ref Guid ctx);
    int GetMute(out bool mute);
  }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr guid, int flags, out IntPtr control);
    int GetSimpleAudioVolume(IntPtr guid, int flags, out IntPtr volume);
    int GetSessionEnumerator(out IAudioSessionEnumerator enumerator);
    int RegisterSessionNotification(IntPtr notify);
    int UnregisterSessionNotification(IntPtr notify);
    int RegisterDuckNotification(string id, IntPtr notify);
    int UnregisterDuckNotification(IntPtr notify);
  }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator { int GetCount(out int count); int GetSession(int index, out IAudioSessionControl2 control); }
  [ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    int GetState(out int state);
    int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    int SetDisplayName([MarshalAs(UnmanagedType.LPWStr)] string name, ref Guid ctx);
    int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
    int SetIconPath([MarshalAs(UnmanagedType.LPWStr)] string path, ref Guid ctx);
    int GetGroupingParam(out Guid param);
    int SetGroupingParam(ref Guid param, ref Guid ctx);
    int RegisterAudioSessionNotification(IntPtr notify);
    int UnregisterAudioSessionNotification(IntPtr notify);
    int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetProcessId(out uint pid);
    int IsSystemSoundsSession();
    int SetDuckingPreference(bool optOut);
  }
  [ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface ISimpleAudioVolume {
    int SetMasterVolume(float level, ref Guid ctx);
    int GetMasterVolume(out float level);
    int SetMute(bool mute, ref Guid ctx);
    int GetMute(out bool mute);
  }
  [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPolicyConfig {
    int Slot1(IntPtr a);
    int Slot2(IntPtr a);
    int Slot3(IntPtr a);
    int Slot4(IntPtr a);
    int Slot5(IntPtr a);
    int Slot6(IntPtr a);
    int Slot7(IntPtr a);
    int Slot8(IntPtr a);
    int Slot9(IntPtr a);
    int Slot10(IntPtr a);
    int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string deviceId, int role);
    int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string deviceId, bool visible);
  }

  const int CLSCTX_ALL = 23;
  const int eRender = 0, eCapture = 1, eConsole = 0, eMultimedia = 1, eCommunications = 2;
  const int DEVICE_STATE_ACTIVE = 1;
  static readonly Guid IID_IAudioEndpointVolume = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
  static readonly Guid IID_IAudioSessionManager2 = new Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F");
  static readonly Guid CLSID_PolicyConfigClient = new Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9");
  static readonly PROPERTYKEY PKEY_Device_FriendlyName = new PROPERTYKEY {
    fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), pid = 14
  };
  static readonly PROPERTYKEY PKEY_Device_DeviceDesc = new PROPERTYKEY {
    fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), pid = 2
  };

  static IMMDeviceEnumerator enumerator;
  static bool inited = false;

  static void Init() {
    if (inited) return;
    CoInitializeEx(IntPtr.Zero, 0);
    Guid iid = new Guid("A95664D2-9614-4F35-A746-DE8DB63617E6");
    object obj;
    var clsid = new Guid("BCDE0395-E52F-467C-8E3D-C4579291692E");
    int hr = CoCreateInstance(ref clsid, IntPtr.Zero, CLSCTX_ALL, ref iid, out obj);
    if (hr != 0) throw new Exception("CoCreateInstance MMDeviceEnumerator failed: " + hr);
    enumerator = (IMMDeviceEnumerator)obj;
    inited = true;
  }

  static string StoreString(IPropertyStore store, PROPERTYKEY key) {
    PROPVARIANT pv;
    if (store.GetValue(ref key, out pv) != 0) return "";
    try {
      if (pv.vt == 31 && pv.p != IntPtr.Zero) return Marshal.PtrToStringUni(pv.p);
      return "";
    } finally { PropVariantClear(ref pv); }
  }

  class Dev {
    public string id; public string name; public bool isDefault;
  }

  static List<Dev> Devices(int flow) {
    Init();
    IMMDeviceCollection col;
    enumerator.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE, out col);
    int count; col.GetCount(out count);
    var list = new List<Dev>();
    string defaultId = "";
    IMMDevice def; if (enumerator.GetDefaultAudioEndpoint(flow, eConsole, out def) == 0) { def.GetId(out defaultId); Marshal.ReleaseComObject(def); }
    for (int i = 0; i < count; i++) {
      IMMDevice dev; col.Item(i, out dev);
      string id; dev.GetId(out id);
      IPropertyStore store; dev.OpenPropertyStore(0, out store);
      string name = StoreString(store, PKEY_Device_FriendlyName);
      if (string.IsNullOrEmpty(name)) name = StoreString(store, PKEY_Device_DeviceDesc);
      list.Add(new Dev { id = id, name = name, isDefault = id == defaultId });
      Marshal.ReleaseComObject(store); Marshal.ReleaseComObject(dev);
    }
    Marshal.ReleaseComObject(col);
    return list;
  }

  static IAudioEndpointVolume EndpointVolume(IMMDevice dev) {
    object obj;
    Guid iid = IID_IAudioEndpointVolume;
    dev.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out obj);
    return (IAudioEndpointVolume)obj;
  }

  static string Esc(string s) {
    if (s == null) return "";
    return s.Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ");
  }

  static string DevJson(List<Dev> list) {
    var sb = new StringBuilder("[");
    for (int i = 0; i < list.Count; i++) {
      if (i > 0) sb.Append(',');
      sb.Append("{\"id\":\"").Append(Esc(list[i].id)).Append("\",\"name\":\"").Append(Esc(list[i].name))
        .Append("\",\"default\":").Append(list[i].isDefault ? "true" : "false").Append('}');
    }
    return sb.Append(']').ToString();
  }

  static string ProcessLabel(uint pid, string fallback) {
    try {
      var p = Process.GetProcessById((int)pid);
      string desc = "";
      try { desc = p.MainModule.FileVersionInfo.FileDescription; } catch { }
      if (!string.IsNullOrEmpty(desc)) return desc;
      return p.ProcessName;
    } catch { return fallback; }
  }

  static string Snapshot() {
    Init();
    var outs = Devices(eRender);
    var ins = Devices(eCapture);
    IMMDevice def; enumerator.GetDefaultAudioEndpoint(eRender, eConsole, out def);
    float vol = 0; bool mute = false;
    if (def != null) {
      var ev = EndpointVolume(def);
      ev.GetMasterVolumeLevelScalar(out vol);
      ev.GetMute(out mute);
      Marshal.ReleaseComObject(ev); Marshal.ReleaseComObject(def);
    }
    var sessions = new List<string>();
    var seen = new HashSet<uint>();
    var devForSessions = Devices(eRender).Count > 0 ? DefaultDevice() : null;
    if (devForSessions != null) {
      object mobj; Guid miid = IID_IAudioSessionManager2;
      devForSessions.Activate(ref miid, CLSCTX_ALL, IntPtr.Zero, out mobj);
      var mgr = (IAudioSessionManager2)mobj;
      IAudioSessionEnumerator e; mgr.GetSessionEnumerator(out e);
      int n; e.GetCount(out n);
      for (int i = 0; i < n; i++) {
        IAudioSessionControl2 c; if (e.GetSession(i, out c) != 0) continue;
        uint pid; c.GetProcessId(out pid);
        int st; c.GetState(out st);
        string rawName; try { c.GetDisplayName(out rawName); } catch { rawName = ""; }
        if (pid == 0) { Marshal.ReleaseComObject(c); continue; }
        if (seen.Contains(pid)) { Marshal.ReleaseComObject(c); continue; }
        seen.Add(pid);
        var sv = (ISimpleAudioVolume)c;
        float svVol; bool svMute;
        sv.GetMasterVolume(out svVol);
        sv.GetMute(out svMute);
        string label = ProcessLabel(pid, rawName);
        sessions.Add("{\"pid\":" + pid + ",\"name\":\"" + Esc(string.IsNullOrEmpty(label) ? rawName : label)
          + "\",\"volume\":" + Math.Round(svVol * 100) + ",\"muted\":" + (svMute ? "true" : "false")
          + ",\"state\":" + st + "}");
        Marshal.ReleaseComObject(c);
      }
      Marshal.ReleaseComObject(e); Marshal.ReleaseComObject(mgr); Marshal.ReleaseComObject(devForSessions);
    }
    var sb = new StringBuilder();
    sb.Append("{\"t\":\"state\",\"master\":{\"volume\":").Append(Math.Round(vol * 100)).Append(",\"muted\":").Append(mute ? "true" : "false")
      .Append("},\"outputs\":").Append(DevJson(outs))
      .Append(",\"inputs\":").Append(DevJson(ins))
      .Append(",\"sessions\":[").Append(string.Join(",", sessions.ToArray())).Append("]}");
    return sb.ToString();
  }

  static IMMDevice DefaultDevice() {
    IMMDevice d; enumerator.GetDefaultAudioEndpoint(eRender, eConsole, out d); return d;
  }

  public static void SetMaster(int percent, bool mute) {
    Init();
    IMMDevice d = DefaultDevice();
    var ev = EndpointVolume(d);
    var ctx = Guid.Empty;
    ev.SetMasterVolumeLevelScalar(Math.Max(0f, Math.Min(1f, percent / 100f)), ref ctx);
    ev.SetMute(mute, ref ctx);
    Marshal.ReleaseComObject(ev); Marshal.ReleaseComObject(d);
  }

  public static void SetApp(uint pid, int percent, bool mute) {
    Init();
    IMMDevice d = DefaultDevice();
    object mobj; Guid miid = IID_IAudioSessionManager2;
    d.Activate(ref miid, CLSCTX_ALL, IntPtr.Zero, out mobj);
    var mgr = (IAudioSessionManager2)mobj;
    IAudioSessionEnumerator e; mgr.GetSessionEnumerator(out e);
    int n; e.GetCount(out n);
    var ctx = Guid.Empty;
    for (int i = 0; i < n; i++) {
      IAudioSessionControl2 c; if (e.GetSession(i, out c) != 0) continue;
      uint spid; c.GetProcessId(out spid);
      if (spid == pid) {
        var sv = (ISimpleAudioVolume)c;
        sv.SetMasterVolume(Math.Max(0f, Math.Min(1f, percent / 100f)), ref ctx);
        sv.SetMute(mute, ref ctx);
      }
      Marshal.ReleaseComObject(c);
    }
    Marshal.ReleaseComObject(e); Marshal.ReleaseComObject(mgr); Marshal.ReleaseComObject(d);
  }

  public static void SetDefault(int flow, string id) {
    Init();
    object obj = Activator.CreateInstance(Type.GetTypeFromCLSID(CLSID_PolicyConfigClient));
    var policy = (IPolicyConfig)obj;
    policy.SetDefaultEndpoint(id, eConsole);
    policy.SetDefaultEndpoint(id, eMultimedia);
    policy.SetDefaultEndpoint(id, eCommunications);
    Marshal.ReleaseComObject(policy);
  }

  public static string Run(string cmd) {
    cmd = (cmd ?? "").Trim();
    if (cmd == "S" || cmd == "") return Snapshot();
    var parts = cmd.Split(' ');
    try {
      if (parts[0] == "M" && parts.Length >= 3) { SetMaster(int.Parse(parts[1]), parts[2] == "1"); return Snapshot(); }
      if (parts[0] == "A" && parts.Length >= 4) { SetApp((uint)int.Parse(parts[1]), int.Parse(parts[2]), parts[3] == "1"); return Snapshot(); }
      if ((parts[0] == "D" || parts[0] == "I") && parts.Length >= 3) {
        int flow = parts[0] == "D" ? eRender : eCapture;
        SetDefault(flow, string.Join(" ", parts, 2, parts.Length - 2));
        return Snapshot();
      }
      return "{\"t\":\"error\",\"message\":\"unknown command\"}";
    } catch (Exception ex) {
      return "{\"t\":\"error\",\"message\":\"" + Esc(ex.Message) + "\"}";
    }
  }
}
'@ -Language CSharp

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
while ($true) {
  $line = $reader.ReadLine()
  if ($null -eq $line) { break }
  $line = $line.Trim()
  if ($line -eq 'Q') { break }
  if ($line -eq '') { continue }
  try { [PetAudio]::Run($line) } catch { '{"t":"error","message":"' + ($_.Exception.Message -replace '"','\"') + '"}' }
}
