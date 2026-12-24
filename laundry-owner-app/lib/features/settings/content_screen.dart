import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';
import '../../core/widgets/kit.dart';
import '../business/business_widgets.dart';
import 'text_editor_page.dart';

final faqsProvider = FutureProvider.autoDispose((ref) async => (await ref.watch(apiProvider).get('/content/faq')).list);

/// The pages the customer app opens. The server has no list of pages, so each is asked for by its address.
const _slugs = ['terms', 'disclaimer', 'privacy', 'about'];

final contentPagesProvider = FutureProvider.autoDispose((ref) async {
  final api = ref.watch(apiProvider);
  final pages = await Future.wait(_slugs.map((slug) async {
    try {
      return {...(await api.get('/content/$slug')).map, 'slug': slug};
    } on ApiException catch (e) {
      if (e.status == 404) return null; // not written yet
      rethrow;
    }
  }));
  return pages.nonNulls.toList();
});

/// Questions & answers and the text pages shown in the customer app.
class ContentScreen extends ConsumerStatefulWidget {
  const ContentScreen({super.key});

  @override
  ConsumerState<ContentScreen> createState() => _ContentScreenState();
}

class _ContentScreenState extends ConsumerState<ContentScreen> {
  bool _faqTab = true;
  String _category = '';

  Future<bool> _open(TextEditorPage page) async => await Navigator.of(context).push<bool>(MaterialPageRoute(fullscreenDialog: true, builder: (_) => page)) ?? false;

  List<String> _categories(List<Map<String, dynamic>> faqs) => {for (final f in faqs) if (str(f['category']).isNotEmpty) str(f['category'])}.toList();

  Future<void> _editFaq([Map<String, dynamic>? faq]) async {
    final api = ref.read(apiProvider);
    final used = _categories(ref.read(faqsProvider).value ?? const []);
    final saved = await _open(TextEditorPage(
      title: faq == null ? 'New FAQ' : 'Edit FAQ',
      headingLabel: 'Question',
      heading: str(faq?['question']),
      extraLabel: 'Category (optional)',
      extraHint: 'Orders, Payment, Delivery',
      extra: str(faq?['category']),
      extraSuggestions: used.isEmpty ? const ['Orders', 'Payment', 'Delivery'] : used,
      bodyLabel: 'Answer',
      body: str(faq?['answer']),
      problem: (v) => v.heading.isEmpty ? 'Enter the question' : (v.body.isEmpty ? 'Enter the answer' : null),
      onSave: (v) async {
        final body = {'question': v.heading, 'answer': v.body, 'category': v.extra};
        faq == null ? await api.post('/admin/faqs', body) : await api.put('/admin/faqs/${faq['id']}', body);
      },
    ));
    if (!saved || !mounted) return;
    toast(context, faq == null ? 'FAQ added' : 'FAQ updated');
    ref.invalidate(faqsProvider);
  }

  Future<void> _deleteFaq(Map<String, dynamic> faq) async {
    final gone = await deleteAfterAsking(
      context,
      title: 'Delete this FAQ?',
      message: str(faq['question']),
      done: 'FAQ deleted',
      run: () => ref.read(apiProvider).delete('/admin/faqs/${faq['id']}'),
    );
    if (gone && mounted) ref.invalidate(faqsProvider);
  }

  Future<void> _editPage([Map<String, dynamic>? page]) async {
    final api = ref.read(apiProvider);
    final id = str(page?['id']);
    final have = {for (final p in ref.read(contentPagesProvider).value ?? const <Map<String, dynamic>>[]) p['slug']};
    final saved = await _open(TextEditorPage(
      title: page == null ? 'New page' : 'Edit page',
      headingLabel: 'Title',
      heading: str(page?['title']),
      extraLabel: page == null ? 'Page address' : null,
      extraHint: 'about',
      extraHelper: 'The app shows these pages: terms, disclaimer, privacy, about. Other addresses are saved but not listed here.',
      extraSuggestions: [for (final s in _slugs) if (!have.contains(s)) s],
      cleanExtra: (s) => s.toLowerCase().replaceAll(RegExp(r'\s+'), '-'),
      bodyLabel: 'Text',
      body: str(page?['content']),
      problem: (v) => v.heading.isEmpty
          ? 'Enter the title'
          : v.body.isEmpty
              ? 'Enter the text'
              : (page == null && v.extra.isEmpty ? 'Enter the page address' : null),
      onSave: (v) async {
        // The built-in disclaimer has no record yet: saving it makes one
        id.isEmpty
            ? await api.post('/admin/content', {'slug': page == null ? v.extra : page['slug'], 'title': v.heading, 'content': v.body})
            : await api.put('/admin/content/$id', {'title': v.heading, 'content': v.body});
      },
    ));
    if (!saved || !mounted) return;
    toast(context, page == null ? 'Page added' : 'Page updated');
    ref.invalidate(contentPagesProvider);
  }

  Future<void> _deletePage(Map<String, dynamic> page) async {
    final gone = await deleteAfterAsking(
      context,
      title: 'Delete ${str(page['title'])}?',
      message: "Customers won't be able to read this page any more.",
      done: 'Page deleted',
      run: () => ref.read(apiProvider).delete('/admin/content/${page['id']}'),
    );
    if (gone && mounted) ref.invalidate(contentPagesProvider);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: const Text('Content & FAQ')),
        floatingActionButton: FloatingActionButton.extended(
          heroTag: 'add-content',
          onPressed: _faqTab ? _editFaq : _editPage,
          icon: const Icon(Icons.add_rounded),
          label: Text(_faqTab ? 'Add FAQ' : 'Add page'),
        ),
        body: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 760),
              child: Segmented(value: _faqTab, options: const {true: 'FAQs', false: 'Pages'}, onChanged: (v) => setState(() => _faqTab = v)),
            ),
          ),
          Expanded(child: _faqTab ? _faqs() : _pages()),
        ]),
      );

  Widget _faqs() => AsyncBody(
        key: const ValueKey('faqs'),
        value: ref.watch(faqsProvider),
        onRefresh: () => ref.refresh(faqsProvider.future),
        data: (list) {
          final cats = _categories(list);
          final cat = cats.contains(_category) ? _category : '';
          return PageList(padding: pagePad.copyWith(bottom: 96), gap: 10, children: [
            if (cats.length > 1) ChipRow(value: cat, options: {'': 'All ${list.length}', for (final c in cats) c: c}, onChanged: (c) => setState(() => _category = c)),
            if (list.isEmpty) const EmptyState(icon: Icons.quiz_outlined, title: 'No FAQs yet', message: 'Answer the questions customers ask most.'),
            for (final f in list)
              if (cat.isEmpty || f['category'] == cat) _FaqCard(f, key: ValueKey(f['id']), onEdit: () => _editFaq(f), onDelete: () => _deleteFaq(f)),
          ]);
        },
      );

  Widget _pages() => AsyncBody(
        key: const ValueKey('pages'),
        value: ref.watch(contentPagesProvider),
        onRefresh: () => ref.refresh(contentPagesProvider.future),
        data: (list) => PageList(padding: pagePad.copyWith(bottom: 96), children: [
          if (list.isEmpty) const EmptyState(icon: Icons.article_outlined, title: 'No pages yet', message: 'Add your terms, privacy policy and disclaimer.'),
          for (final p in list) _pageCard(p),
        ]),
      );

  Widget _pageCard(Map<String, dynamic> p) {
    final hasId = str(p['id']).isNotEmpty;
    // Without its id the server can't change a page; only the disclaimer's built-in text can be replaced by a new one
    final editable = hasId || p['slug'] == 'disclaimer';
    return AppCard(
      padding: const EdgeInsets.fromLTRB(14, 8, 4, 14),
      onTap: editable ? () => _editPage(p) : () => _read(p),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const IconTile(Icons.article_outlined, size: 38),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(p['title']), style: context.text.titleSmall?.copyWith(fontWeight: FontWeight.w800, color: AppColors.navy)),
              Text('/${str(p['slug'])}', style: context.text.bodySmall?.copyWith(color: AppColors.faint)),
            ]),
          ),
          if (hasId)
            EditMenu(onEdit: () => _editPage(p), onDelete: () => _deletePage(p))
          else if (editable)
            IconButton(tooltip: 'Edit', onPressed: () => _editPage(p), icon: const Icon(Icons.edit_outlined, color: AppColors.muted))
          else
            const Padding(padding: EdgeInsets.all(12), child: Icon(Icons.lock_outline_rounded, size: 20, color: AppColors.faint)),
        ]),
        const SizedBox(height: 8),
        Padding(
          padding: const EdgeInsets.only(right: 10),
          child: Text(str(p['content']), maxLines: 3, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(height: 1.45)),
        ),
        if (!editable)
          Padding(
            padding: const EdgeInsets.only(top: 8, right: 10),
            child: Text("Read only: this page can't be changed from here yet.", style: context.text.bodySmall?.copyWith(color: AppColors.amber, fontWeight: FontWeight.w600)),
          ),
      ]),
    );
  }

  Future<void> _read(Map<String, dynamic> p) =>
      showAppSheet<void>(context, title: str(p['title']), builder: (c, _) => [Text(str(p['content']), style: c.text.bodyMedium?.copyWith(height: 1.55))]);
}

class _FaqCard extends StatefulWidget {
  const _FaqCard(this.faq, {super.key, required this.onEdit, required this.onDelete});
  final Map<String, dynamic> faq;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  State<_FaqCard> createState() => _FaqCardState();
}

class _FaqCardState extends State<_FaqCard> {
  bool _open = false;

  @override
  Widget build(BuildContext context) => AppCard(
        padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
        onTap: () => setState(() => _open = !_open),
        child: AnimatedSize(
          duration: const Duration(milliseconds: 180),
          alignment: Alignment.topCenter,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Semantics(
              expanded: _open,
              child: Row(children: [
                Expanded(child: Text(str(widget.faq['question']), style: context.text.bodyMedium?.copyWith(fontWeight: FontWeight.w700, color: AppColors.navy))),
                const SizedBox(width: 8),
                AnimatedRotation(turns: _open ? 0.5 : 0, duration: const Duration(milliseconds: 180), child: const Icon(Icons.expand_more_rounded, color: AppColors.muted)),
              ]),
            ),
            if (str(widget.faq['category']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Pill(str(widget.faq['category']), tone: Tone.sky)),
            if (_open) ...[
              const SizedBox(height: 10),
              Text(str(widget.faq['answer']), style: context.text.bodyMedium?.copyWith(height: 1.5)),
              const SizedBox(height: 6),
              Wrap(children: [
                TextButton.icon(onPressed: widget.onEdit, icon: const Icon(Icons.edit_outlined, size: 18), label: const Text('Edit')),
                TextButton.icon(
                  onPressed: widget.onDelete,
                  style: TextButton.styleFrom(foregroundColor: AppColors.red),
                  icon: const Icon(Icons.delete_outline_rounded, size: 18),
                  label: const Text('Delete'),
                ),
              ]),
            ],
          ]),
        ),
      );
}
