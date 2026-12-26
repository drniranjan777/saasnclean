/// Build-time settings. Pass them with `--dart-define-from-file=env/dev.json` (see README).
class Env {
  Env._();

  /// Address of the company directory (laundry-directory). With it, people sign in with a Company Code and the app
  /// talks to that company's server; without it the app serves one client, at [apiBaseUrl].
  static const directoryUrl = String.fromEnvironment('DIRECTORY_URL');
  static const usesCompanyCode = directoryUrl != '';

  /// Base URL of the API, ending in /api/v1. The default suits the Android emulator talking to the backend on this PC.
  static const apiBaseUrl = String.fromEnvironment('API_BASE_URL', defaultValue: 'http://10.0.2.2:5002/api/v1');

  /// Where Contact support on the sign-in page goes
  static const supportUrl = String.fromEnvironment('SUPPORT_URL', defaultValue: 'https://nexonweb.com/contact-us/');

  static const appName = 'NClean POS';
  static const appVersion = '1.8.0';
}

/// The server in use: the signed-in company's, or the one the app was built for.
class Server {
  Server._();
  static String apiBaseUrl = Env.apiBaseUrl;

  /// Whose server it is: the business's name in messages to its customers (without Company Codes, NClean's own shop)
  static String name = 'NClean';
}
