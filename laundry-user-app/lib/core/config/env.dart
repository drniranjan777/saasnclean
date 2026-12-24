/// Build-time settings of the client this app is built for. `dart run tool/client.dart` fills them in from
/// `clients/<code>/client.json` (see README); the defaults suit a run on this PC.
class Env {
  Env._();

  /// Base URL of the API, ending in /api/v1.
  /// The default suits the Android emulator talking to the backend on the dev PC (port 5002).
  static const apiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:5002/api/v1');

  /// The client's name, wherever the app names itself.
  static const appName = String.fromEnvironment('APP_NAME', defaultValue: 'The Laundry Store');

  /// Compared with the backend's minimumAppVersion to force an update.
  static const appVersion = String.fromEnvironment('APP_VERSION', defaultValue: '1.0.0');
}
