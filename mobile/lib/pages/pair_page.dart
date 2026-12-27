import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../sync/sync_client.dart';
import '../theme.dart';
import '../widgets/common.dart';

class PairPage extends StatefulWidget {
  const PairPage({super.key, required this.client});

  final SyncClient client;

  @override
  State<PairPage> createState() => _PairPageState();
}

class _PairPageState extends State<PairPage> {
  final _pasteController = TextEditingController();
  final _hostController = TextEditingController();
  final _portController = TextEditingController(text: '39527');
  final _tokenController = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _pasteController.dispose();
    _hostController.dispose();
    _portController.dispose();
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _apply(PairingInfo? info, {String? error}) async {
    if (info == null) {
      setState(() => _error = error ?? '配对信息格式不对，请重新扫码或复制完整内容');
      return;
    }
    setState(() => _error = null);
    await widget.client.pair(info);
  }

  Future<void> _scan() async {
    final raw = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => const _ScannerPage()),
    );
    if (raw == null || !mounted) return;
    await _apply(PairingInfo.parse(raw));
  }

  Future<void> _pasteFromClipboard() async {
    final data = await Clipboard.getData(Clipboard.kTextPlain);
    final text = data?.text ?? '';
    _pasteController.text = text;
    if (text.trim().isNotEmpty) await _apply(PairingInfo.parse(text));
  }

  Future<void> _manualConnect() async {
    final host = _hostController.text.trim();
    final port = int.tryParse(_portController.text.trim());
    final token = _tokenController.text.trim();
    if (host.isEmpty || port == null || token.isEmpty) {
      setState(() => _error = '请把 IP、端口、配对码三项都填完整');
      return;
    }
    await _apply(PairingInfo.manual(host: host, port: port, token: token));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('配对电脑')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          InfoCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Text('🍎', style: TextStyle(fontSize: 30)),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('史蒂夫的小屋 · 手机端', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: context.pal.ink)),
                          SizedBox(height: 4),
                          Text('打开电脑上的 StevePet → 小屋 →「手机同步」，用手机扫一扫二维码就能连上。',
                              style: TextStyle(fontSize: 13, color: context.pal.inkSoft, height: 1.5)),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Text(
                  '手机和电脑要连同一个 Wi-Fi（电脑开热点给手机连也行）；只做局域网直连，不上传云端。',
                  style: TextStyle(fontSize: 12, color: context.pal.inkSoft, height: 1.5),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          FilledButton.icon(
            onPressed: _scan,
            icon: const Icon(Icons.qr_code_scanner),
            label: const Text('扫码配对'),
            style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(50)),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: _pasteFromClipboard,
            icon: const Icon(Icons.content_paste),
            label: const Text('粘贴配对信息'),
            style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(46)),
          ),
          if (_error != null) ...[
            const SizedBox(height: 10),
            Text(_error!, style: TextStyle(color: context.pal.danger, fontSize: 13)),
          ],
          const SectionTitle('扫不了码？手动填写'),
          InfoCard(
            child: Column(
              children: [
                TextField(
                  controller: _pasteController,
                  maxLines: 2,
                  decoration: InputDecoration(
                    labelText: '粘贴整段配对信息（可选）',
                    hintText: '{"v":1,"name":...}',
                    suffixIcon: IconButton(
                      icon: const Icon(Icons.check),
                      onPressed: () => _apply(PairingInfo.parse(_pasteController.text)),
                    ),
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      flex: 3,
                      child: TextField(
                        controller: _hostController,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(labelText: '电脑 IP', hintText: '192.168.1.10'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      flex: 2,
                      child: TextField(
                        controller: _portController,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(labelText: '端口'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _tokenController,
                  decoration: const InputDecoration(labelText: '配对码（token）'),
                ),
                const SizedBox(height: 12),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.tonal(onPressed: _manualConnect, child: const Text('连接电脑')),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Text(
            '提示：电脑端「手机同步」页签里能看到 IP、端口和配对码；Windows 防火墙弹窗时请点「允许访问」。',
            style: TextStyle(fontSize: 12, color: context.pal.inkSoft, height: 1.5),
          ),
        ],
      ),
    );
  }
}

class _ScannerPage extends StatefulWidget {
  const _ScannerPage();

  @override
  State<_ScannerPage> createState() => _ScannerPageState();
}

class _ScannerPageState extends State<_ScannerPage> {
  bool _handled = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('扫描电脑上的二维码')),
      body: Stack(
        children: [
          MobileScanner(
            onDetect: (capture) {
              if (_handled) return;
              for (final barcode in capture.barcodes) {
                final raw = barcode.rawValue;
                if (raw != null && raw.trim().isNotEmpty) {
                  final info = PairingInfo.parse(raw);
                  if (info != null) {
                    _handled = true;
                    Navigator.of(context).pop(raw);
                    return;
                  }
                }
              }
            },
          ),
          Positioned(
            left: 0,
            right: 0,
            bottom: 28,
            child: Center(
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(999)),
                child: const Text('把电脑上的配对二维码放进框里', style: TextStyle(color: Colors.white, fontSize: 13)),
              ),
            ),
          ),
        ],
      ),
    );
  }
}