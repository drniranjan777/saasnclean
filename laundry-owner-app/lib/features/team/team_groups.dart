import '../../core/utils/format.dart';

/// The levels an owner can give: name and what they may do
const staffRoles = {
  'manager': ('Branch Manager', 'Runs one store: orders, partners, receiving approvals, invoice settings for the store'),
  'counter_staff': ('Counter Staff', 'Front desk: new orders, accept app orders, payments, handover, customers'),
  'workshop_staff': ('Workshop Staff', 'Processing only: start cleaning, mark ready, garment stages, count received bags'),
};

typedef StoreStaff = ({Map<String, dynamic> store, List<Map<String, dynamic>> staff});

List<Map<String, dynamic>> filterStaff(List<Map<String, dynamic>> staff, {String role = '', String query = ''}) {
  final q = query.trim().toLowerCase();
  final digits = q.replaceAll(RegExp(r'\D'), '');
  return [
    for (final r in staff)
      if ((role.isEmpty || r['role'] == role) && (q.isEmpty || '${r['name']}\n${r['email']}'.toLowerCase().contains(q) || (digits.length >= 3 && str(r['phone']).contains(digits)))) r,
  ];
}

/// One group per store (by name), managers first. [withEmpty] also lists stores nobody works at.
List<StoreStaff> groupStaff(List<Map<String, dynamic>> staff, List<Map<String, dynamic>> stores, {bool withEmpty = false}) {
  final byStore = <String, List<Map<String, dynamic>>>{};
  for (final r in staff) {
    (byStore[str(asMap(r['location'])['id'])] ??= []).add(r);
  }
  final levels = staffRoles.keys.toList();
  int level(Map<String, dynamic> r) => levels.contains(r['role']) ? levels.indexOf(str(r['role'])) : levels.length;
  int byName(Map<String, dynamic> a, Map<String, dynamic> b) => str(a['name']).toLowerCase().compareTo(str(b['name']).toLowerCase());
  for (final l in byStore.values) {
    l.sort((a, b) => level(a) != level(b) ? level(a) - level(b) : byName(a, b));
  }
  return [
    for (final s in [...stores]..sort(byName))
      if (byStore.remove(str(s['id'])) case final l?) (store: s, staff: l) else if (withEmpty) (store: s, staff: const []),
    // Staff whose store isn't in the list
    for (final l in byStore.values) (store: l.first['location'] == null ? {'name': 'No store'} : asMap(l.first['location']), staff: l),
  ];
}
