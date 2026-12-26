import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/api/api.dart';
import '../../core/api/connection.dart';
import '../../core/session/store_scope.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/forms.dart';

/// One list and its filters. [query] is encoded text, so that equal filters are the same provider.
typedef PageQuery = ({String path, String key, String query});

/// [key]: the name of the rows in the answer ("users", "invoices"…). Empty filters are left out.
PageQuery pageQuery(String path, String key, Map<String, Object?> filters) => (
      path: path,
      key: key,
      query: Uri(queryParameters: {
        for (final e in filters.entries)
          if (str(e.value).isNotEmpty) e.key: str(e.value),
      }).query,
    );

/// The pages loaded so far. [last] is the newest answer, for counts and totals.
class Paged {
  const Paged({required this.rows, required this.last, required this.page});
  final List<Map<String, dynamic>> rows;
  final Map<String, dynamic> last;
  final int page;

  int get total => toInt(last['total']);
  int get left => page >= toInt(last['totalPages']) || total <= rows.length ? 0 : total - rows.length;
}

/// Rows of [next] added to [rows]; one that moved to the next page meanwhile isn't shown twice.
List<Map<String, dynamic>> appendRows(List<Map<String, dynamic>> rows, List<Map<String, dynamic>> next) {
  final ids = {for (final r in rows) r['id']};
  return [...rows, for (final r in next) if (!ids.contains(r['id'])) r];
}

class PagedController extends AsyncNotifier<Paged> {
  PagedController(this.arg);
  final PageQuery arg;

  Future<Paged> _fetch(int page, [List<Map<String, dynamic>> before = const []]) async {
    final d = (await ref.read(apiProvider).get(arg.path, query: {...Uri.splitQueryString(arg.query), 'page': page})).map;
    return Paged(rows: appendRows(before, asList(d[arg.key])), last: d, page: page);
  }

  @override
  Future<Paged> build() {
    ref.watch(storeScopeProvider);
    reloadWhenBack(ref);
    return _fetch(1);
  }

  /// Throws when it fails; the rows already shown stay.
  Future<void> more() async {
    final was = state.value;
    if (was == null) return;
    final next = await _fetch(was.page + 1, was.rows);
    if (ref.mounted && identical(state.value, was)) state = AsyncData(next); // not refreshed meanwhile
  }
}

final pagedProvider = AsyncNotifierProvider.autoDispose.family<PagedController, Paged, PageQuery>(PagedController.new);

/// "Show 40 more" under a list; nothing when all rows are shown.
class ShowMore extends ConsumerStatefulWidget {
  const ShowMore(this.query, {super.key});
  final PageQuery query;

  @override
  ConsumerState<ShowMore> createState() => _ShowMoreState();
}

class _ShowMoreState extends ConsumerState<ShowMore> {
  bool _busy = false;

  Future<void> _more() async {
    setState(() => _busy = true);
    try {
      await ref.read(pagedProvider(widget.query).notifier).more();
    } catch (e) {
      if (mounted) toastError(context, e);
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final left = ref.watch(pagedProvider(widget.query)).value?.left ?? 0;
    if (left == 0) return const SizedBox.shrink();
    return OutlinedButton(
      onPressed: _busy ? null : _more,
      child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.4)) : Text('Show more (${count(left)} left)'),
    );
  }
}
