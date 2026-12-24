import '../../core/utils/format.dart';

const conditions = {'': 'Not set', 'good': 'Good', 'stained': 'Stained', 'torn': 'Torn', 'faded': 'Faded', 'button missing': 'Button missing', 'damaged': 'Damaged'};

/// What can still be counted in (the server refuses the others)
const receivable = {'pending', 'confirmed', 'pickup_scheduled', 'picked_up', 'in_process'};
bool isCounted(Map<String, dynamic> booking) => const ['verified', 'approved', 'discrepancy'].contains(booking['verificationStatus']);

/// One garment line while it is counted. [extra] lines weren't on the pickup: nothing was expected.
class CountLine {
  CountLine({required this.id, required this.name, this.expected = 0, int? received, this.condition = '', this.note = '', this.extra = false}) : received = received ?? expected;

  factory CountLine.item(Map<String, dynamic> i) => CountLine(
        id: str(i['id']),
        name: str(i['name']),
        expected: toInt(i['expected']),
        received: i['receivedQuantity'] == null ? null : toInt(i['receivedQuantity']),
        condition: str(i['receiveCondition']),
        note: str(i['receiveNote']),
      );

  final String id; // the order line's id, or the catalogue item's for an extra piece
  final String name;
  final int expected;
  final bool extra;
  int received;
  String condition;
  String reason = '';
  String note;

  int get difference => received - expected;
  bool get differs => extra || difference != 0;
  bool get needsReason => differs && reason.trim().length < 3;
}

class CountSheet {
  CountSheet(this.lines);
  factory CountSheet.of(List<Map<String, dynamic>> items) => CountSheet([for (final i in items) CountLine.item(i)]);

  final List<CountLine> lines;
  final List<CountLine> extra = [];
  String note = '';

  Iterable<CountLine> get all => lines.followedBy(extra);
  int get expected => all.fold(0, (n, l) => n + l.expected);
  int get received => all.fold(0, (n, l) => n + l.received);
  int get differences => all.where((l) => l.differs).length;

  /// What still stops the count from being saved, or null
  String? get problem {
    final l = all.where((l) => l.needsReason).firstOrNull;
    if (l == null) return null;
    return l.extra ? 'Say why ${l.name} was not on the pickup' : 'Say why ${l.name} is ${l.received} instead of ${l.expected}';
  }

  Map<String, dynamic> get payload => {
        'lines': [
          for (final l in lines)
            {'bookingItemId': l.id, 'receivedQuantity': l.received, 'condition': l.condition, 'reason': l.differs ? l.reason.trim() : '', 'note': l.note.trim()},
        ],
        'extra': [
          for (final x in extra) {'itemId': x.id, 'name': x.name, 'receivedQuantity': x.received, 'condition': x.condition, 'reason': x.reason.trim()},
        ],
        'note': note.trim(),
      };
}
