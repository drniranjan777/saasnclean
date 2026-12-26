/// Addresses of the app's screens. Open them with context.push(Routes.x); the bottom tabs with context.go.
class Routes {
  Routes._();
  static const splash = '/splash';
  static const login = '/login';

  // Bottom tabs
  static const home = '/home';
  static const orders = '/orders'; // ?stage=new|pickup|progress|ready|out|delivered
  static const customers = '/customers';
  static const receiving = '/receiving';
  static const more = '/more';

  static const pos = '/pos';
  static const offlineBills = '/offline-bills';
  static String order(String id) => '/order/$id';
  static String garments(String id) => '/garments/$id';
  static const tagLookup = '/tag';
  static const history = '/history'; // ?status=&payment=&type=&method=&from=&to=
  static String receivingSheet(String id) => '/receiving-sheet/$id';
  static String customer(String id) => '/customer/$id';
  static const invoices = '/invoices';
  static const partners = '/partners';
  static const team = '/team';
  static const schedulePickup = '/schedule-pickup';
  static const reports = '/reports';
  static String report(String key) => '/report/$key';
  static const categories = '/categories';
  static const items = '/items';
  static const services = '/services';
  static const locations = '/locations';
  static const invoiceSettings = '/invoice-settings';
  static const walletCredits = '/wallet-credits';
  static const walletPackages = '/wallet-packages';
  static const subscriptions = '/subscriptions';
  static const promoCodes = '/promo-codes';
  static const pincodes = '/pincodes';
  static const gst = '/gst';
  static const payments = '/online-payments';
  static const content = '/content';
  static const subscription = '/subscription';
}
