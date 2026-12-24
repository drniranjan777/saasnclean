import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/router/routes.dart';
import '../../core/theme/app_theme.dart';
import '../../core/utils/format.dart';
import '../../core/widgets/kit.dart';
import 'report_data.dart';

/// All reports, by group. The list comes from the API, so a new report shows up by itself.
class ReportsScreen extends ConsumerWidget {
  const ReportsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => Scaffold(
        appBar: AppBar(title: const Text('Reports')),
        body: AsyncBody(
          value: ref.watch(reportListProvider),
          onRefresh: () => ref.refresh(reportListProvider.future),
          data: (d) {
            final reports = asList(d['reports']);
            final named = asList(d['groups']);
            final groups = [
              for (final g in named) (str(g['key']), str(g['title'])),
              for (final k in {for (final r in reports) str(r['group'])}) if (!named.any((g) => g['key'] == k)) (k, humanize(k)),
            ];
            return PageList(children: [
              const StorePill(),
              if (reports.isEmpty) const EmptyState(icon: Icons.bar_chart_rounded, title: 'No reports yet'),
              for (final (key, title) in groups)
                if (reports.any((r) => r['group'] == key)) ...[
                  SectionTitle(title),
                  AppCard(
                    padding: EdgeInsets.zero,
                    child: Column(children: [
                      for (final (i, r) in reports.where((r) => r['group'] == key).indexed) ...[
                        if (i > 0) const Divider(indent: 68),
                        _ReportRow(r),
                      ],
                    ]),
                  ),
                ],
            ]);
          },
        ),
      );
}

class _ReportRow extends StatelessWidget {
  const _ReportRow(this.report);
  final Map<String, dynamic> report;

  @override
  Widget build(BuildContext context) {
    final (icon, tone) = reportIcon(report['key']);
    return InkWell(
      onTap: () => context.push(Routes.report(str(report['key']))),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(14, 12, 10, 12),
        child: Row(children: [
          IconTile(icon, tone: tone),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(str(report['title']), style: context.text.bodyLarge?.copyWith(fontWeight: FontWeight.w700, color: AppColors.navy)),
              Text(str(report['description']), maxLines: 2, overflow: TextOverflow.ellipsis, style: context.text.bodySmall?.copyWith(color: AppColors.muted)),
            ]),
          ),
          const SizedBox(width: 6),
          const Icon(Icons.chevron_right_rounded, color: AppColors.faint),
        ]),
      ),
    );
  }
}
