import 'package:flutter_test/flutter_test.dart';
import 'package:istreecare_user/features/orders/data/orders_repository.dart';

Order _order(List<Map<String, dynamic>> items, [Map<String, dynamic> more = const {}]) => Order.fromJson({
      'id': 'b1', 'orderNumber': '0013', 'status': 'delivered', 'orderType': 'online', 'paymentMethod': 'upi', 'paymentStatus': 'pending', 'total': 340.2, 'items': items, ...more,
    });

void main() {
  const weighed = {'itemId': 'w', 'name': 'Laundry', 'quantity': 1, 'price': '249.20', 'lineTotal': '249.20', 'kg': '2.800', 'kgRate': '89.00', 'pieces': 9};
  const shirt = {'itemId': 's', 'name': 'Shirt', 'quantity': 2, 'price': '45.50', 'lineTotal': '91.00', 'kg': null, 'pieces': null};

  test('clothes billed by weight say their weight and count', () {
    final o = _order([weighed, shirt]);
    expect(o.lines.map((l) => l.amountText), ['2.8 kg × ₹89 · 9 clothes', '2 × ₹45.50']);
    expect(o.lines.map((l) => l.short), ['Laundry · 2.8 kg', 'Shirt × 2']);
    expect(o.itemCount, 11);
    expect(OrderLine.fromJson({...weighed, 'kg': 10, 'pieces': null}).amountText, '10 kg × ₹89');
    // Priced at the store, so they can't go into the cart
    expect(o.reorderable.map((l) => l.name), ['Shirt']);
    expect(o.servicesNotReordered, ['Weighed']);
  });

  test('after a part payment only the balance is asked for', () {
    expect(_order([shirt], {'payment': {'amountPaid': 100, 'balanceDue': 240.2, 'paymentState': 'partially_paid'}}).amountDue, 240.2);
    expect(_order([shirt]).amountDue, 340.2);
  });
}
