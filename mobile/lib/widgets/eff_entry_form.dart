// 快捷入口新增/编辑表单（底部弹窗）：名称、类型、目标路径/网址、备注。
import 'package:flutter/material.dart';

import '../efficiency/command_render.dart';
import '../theme.dart';

class EffEntryForm extends StatefulWidget {
  const EffEntryForm({super.key, this.initial});

  /// 传入表示编辑；为空表示新增。
  final EffItem? initial;

  @override
  State<EffEntryForm> createState() => _EffEntryFormState();
}

class _EffEntryFormState extends State<EffEntryForm> {
  static const _categories = ['file', 'folder', 'web'];

  late final TextEditingController _name;
  late final TextEditingController _target;
  late final TextEditingController _note;
  late final TextEditingController _icon;
  late String _category;
  String? _error;

  @override
  void initState() {
    super.initState();
    final initial = widget.initial;
    _category = (initial != null && _categories.contains(initial.category)) ? initial.category : 'file';
    _name = TextEditingController(text: initial?.name ?? '');
    _target = TextEditingController(text: initial?.target ?? '');
    _note = TextEditingController(text: initial?.note ?? '');
    // 桌面端设置的图片图标不在手机上改，留空保存时电脑端会保留原图片。
    _icon = TextEditingController(text: (initial != null && !initial.hasImageIcon) ? (initial.icon ?? '') : '');
  }

  @override
  void dispose() {
    _name.dispose();
    _target.dispose();
    _note.dispose();
    _icon.dispose();
    super.dispose();
  }

  String get _targetHint {
    switch (_category) {
      case 'folder':
        return r'电脑上的文件夹路径，例如 D:\Projects 或 C:\Users\你的用户名\Desktop';
      case 'web':
        return '网址，例如 https://example.com（点按后在手机浏览器打开）';
      case 'file':
      default:
        return r'电脑上的文件路径，例如 D:\报告\总结.docx、D:\网页\index.html 或 D:\Tools\app.exe（点按后发到电脑打开）';
    }
  }

  void _submit() {
    final problem = validateEffEntryForm(
      name: _name.text,
      category: _category,
      target: _target.text,
      note: _note.text,
      icon: _icon.text,
    );
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    Navigator.of(context).pop(buildEffEntryInput(
      name: _name.text,
      category: _category,
      target: _target.text,
      note: _note.text,
      icon: _icon.text,
    ));
  }

  @override
  Widget build(BuildContext context) {
    final pal = context.pal;
    final editing = widget.initial != null;
    return Padding(
      padding: EdgeInsets.fromLTRB(18, 0, 18, 18 + MediaQuery.of(context).viewInsets.bottom),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(editing ? '编辑快捷入口' : '添加快捷入口', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: pal.ink)),
            const SizedBox(height: 4),
            Text(
              '改动会写回电脑端的效率模块，两边清单保持一致。',
              style: TextStyle(fontSize: 12, color: pal.inkSoft),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _name,
              maxLength: 40,
              decoration: const InputDecoration(labelText: '名称', hintText: '例如：课程表 / B站 / 论文资料'),
              onChanged: (_) {
                if (_error != null) setState(() => _error = null);
              },
            ),
            const SizedBox(height: 4),
            Text('类型', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: pal.ink)),
            const SizedBox(height: 6),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final category in _categories)
                  ChoiceChip(
                    label: Text(effCategoryLabel(category)),
                    selected: _category == category,
                    onSelected: (_) => setState(() {
                      _category = category;
                      _error = null;
                    }),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _target,
              minLines: 1,
              maxLines: 3,
              maxLength: 4096,
              decoration: InputDecoration(labelText: _category == 'web' ? '网址' : '目标路径', hintText: _targetHint, hintMaxLines: 2),
              onChanged: (_) {
                if (_error != null) setState(() => _error = null);
              },
            ),
            const SizedBox(height: 4),
            TextField(
              controller: _icon,
              maxLength: 16,
              decoration: InputDecoration(
                labelText: '自定义图标（可选）',
                hintText: '填 1 个表情或短符号，例如 📄 🌐 📁',
                helperText: (widget.initial?.hasImageIcon ?? false) ? '当前使用电脑端设置的图片图标；这里留空会保留它' : null,
              ),
              onChanged: (_) {
                if (_error != null) setState(() => _error = null);
              },
            ),
            const SizedBox(height: 4),
            TextField(
              controller: _note,
              maxLength: 200,
              decoration: const InputDecoration(labelText: '备注（可选）', hintText: '只给自己看的说明'),
            ),
            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Row(
                  children: [
                    Icon(Icons.error_outline, size: 16, color: pal.danger),
                    const SizedBox(width: 6),
                    Expanded(child: Text(_error!, style: TextStyle(fontSize: 12.5, color: pal.danger, fontWeight: FontWeight.w700))),
                  ],
                ),
              ),
            const SizedBox(height: 6),
            Row(
              children: [
                Expanded(
                  child: FilledButton.icon(
                    onPressed: _submit,
                    icon: const Icon(Icons.check, size: 18),
                    label: Text(editing ? '保存并同步到电脑' : '添加并同步到电脑'),
                  ),
                ),
                const SizedBox(width: 8),
                TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('取消')),
              ],
            ),
          ],
        ),
      ),
    );
  }
}