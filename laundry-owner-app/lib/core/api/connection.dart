import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Whether the server answers. [back] counts the times it came back, for screens that then load again.
typedef Link = ({bool offline, int back});

/// Told by every request (api.dart): one without an answer means offline, any answer means online again.
class Connection extends Notifier<Link> {
  @override
  Link build() => (offline: false, back: 0);

  bool get offline => state.offline;

  void heard(bool answered) {
    if (!ref.mounted || answered != state.offline) return;
    state = (offline: !answered, back: answered ? state.back + 1 : state.back);
  }
}

final connectionProvider = NotifierProvider<Connection, Link>(Connection.new);

/// In a provider that shows data of the server: load it again once the server answers again
void reloadWhenBack(Ref ref) => ref.listen(connectionProvider.select((c) => c.back), (_, _) => ref.invalidateSelf());
