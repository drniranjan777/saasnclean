import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/format.dart';

/// Order statuses in the order they happen (plus cancelled).
enum OrderStatus {
  pending('pending', 'Awaiting payment', 'Order placed'),
  confirmed('confirmed', 'Order placed', 'Order placed'),
  pickupScheduled('pickup_scheduled', 'Order accepted', 'Order accepted'),

  /// Accepted, and the pickup partner has left to collect it: a time on the order, not a status the server sends
  outForPickup('out_for_pickup', 'Out for pickup', 'Out for pickup'),
  pickedUp('picked_up', 'Picked up', 'Clothes picked up'),
  inProcess('in_process', 'In process', 'Cleaning & ironing'),
  ready('ready', 'Ready', 'Ready for delivery'),
  outForDelivery('out_for_delivery', 'Out for delivery', 'Out for delivery'),
  delivered('delivered', 'Delivered', 'Delivered'),
  readyForPickup('ready_for_pickup', 'Ready to collect', 'Ready to collect at the store'),
  collected('collected', 'Collected', 'Collected'),
  cancelled('cancelled', 'Cancelled', 'Cancelled');

  const OrderStatus(this.api, this.label, this.step);
  final String api;
  final String label; // chip text
  final String step; // tracker step text

  static OrderStatus from(String? value) => OrderStatus.values.firstWhere((s) => s.api == value, orElse: () => OrderStatus.pending);

  bool get isActive => this != delivered && this != collected && this != cancelled;

  /// Handed over to the customer: delivered, or collected at the store
  bool get isCompleted => this == delivered || this == collected;

  Color get color => switch (this) {
        delivered || collected => AppColors.success,
        cancelled => AppColors.error,
        pending => AppColors.warning,
        outForDelivery || ready || readyForPickup => AppColors.skyDeep,
        _ => AppColors.primary,
      };

  /// Tracker steps for a home pickup and delivery (pending and confirmed share the first one).
  static const trackerSteps = [confirmed, pickupScheduled, outForPickup, pickedUp, inProcess, ready, outForDelivery, delivered];

  /// Tracker steps when the customer collects the clothes at the store.
  static const collectionSteps = [confirmed, pickupScheduled, outForPickup, pickedUp, inProcess, ready, readyForPickup, collected];

  /// Store orders: handed in at the counter, collected there.
  static const storeSteps = [confirmed, inProcess, ready, readyForPickup, collected];
}

class OrderLine {
  const OrderLine({required this.name, required this.quantity, required this.price, required this.lineTotal, this.itemId, this.color, this.size, this.note, this.serviceName, this.kg = 0, this.kgRate = 0, this.pieces = 0});

  final String? itemId; // null for custom store items
  final String name;
  final int quantity;
  final double price;
  final double lineTotal;
  final String? color;
  final String? size;
  final String? note;

  /// "Dry Cleaning"; null for the default service, in the orders list, and from a server that doesn't send it
  final String? serviceName;

  /// Billed by weight: [kg] at [kgRate] for 1 kg, and how many clothes are in it (0: not counted)
  final double kg;
  final double kgRate;
  final int pieces;

  bool get weighed => kg > 0;
  String get _kg => '${kg.toStringAsFixed(3).replaceFirst(RegExp(r'\.?0+$'), '')} kg';

  /// "2 × ₹50", "2.8 kg × ₹89 · 9 clothes"
  String get amountText => weighed ? '$_kg × ${rupees(kgRate)}${pieces > 0 ? ' · $pieces ${pieces == 1 ? 'piece' : 'clothes'}' : ''}' : '$quantity × ${rupees(price)}';

  /// "Shirt × 2", "Clothes · 2.8 kg"
  String get short => weighed ? '$name · $_kg' : '$name × $quantity';

  String get options => [color, size].whereType<String>().where((s) => s.isNotEmpty).join(' · ');

  factory OrderLine.fromJson(Map<String, dynamic> json) => OrderLine(
        itemId: json['itemId'] as String?,
        name: json['name'] as String? ?? 'Item',
        quantity: (json['quantity'] as num?)?.toInt() ?? 1,
        price: toDouble(json['price']),
        lineTotal: toDouble(json['lineTotal']),
        color: json['color'] as String?,
        size: json['size'] as String?,
        note: json['itemNote'] as String?,
        kg: toDouble(json['kg']),
        kgRate: toDouble(json['kgRate']),
        pieces: toDouble(json['pieces']).toInt(),
        serviceName: switch (json['serviceName']) { final String s when s.trim().isNotEmpty => s.trim(), _ => null },
      );
}

class OrderAddress {
  const OrderAddress({required this.fullName, required this.lines, this.phone, this.label});

  final String fullName;
  final String lines;
  final String? phone;
  final String? label;

  factory OrderAddress.fromJson(Map<String, dynamic> json) => OrderAddress(
        fullName: json['fullName'] as String? ?? '',
        phone: json['phone'] as String?,
        label: json['label'] as String?,
        lines: (usesAreas ? [json['addressLine'], json['pincode'], json['city']] : [json['addressLine'], json['city'], json['state'], json['pincode']]).whereType<String>().where((s) => s.isNotEmpty).join(', '),
      );
}

/// A step that happened, from the order's history: a status reached, or a failed pickup / delivery attempt.
class TimelineEvent {
  const TimelineEvent({required this.type, this.status, this.reason, this.at});

  final String type; // status, driver_assigned, pickup_failed, delivery_failed
  final OrderStatus? status;
  final String? reason;
  final DateTime? at;

  bool get isFailure => type == 'pickup_failed' || type == 'delivery_failed';

  factory TimelineEvent.fromJson(Map<String, dynamic> json) => TimelineEvent(
        type: json['type'] as String? ?? 'status',
        status: json['status'] == null ? null : OrderStatus.from(json['status'] as String),
        reason: json['reason'] as String?,
        at: DateTime.tryParse(json['at'] as String? ?? ''),
      );
}

class Order {
  const Order({
    required this.id,
    required this.orderNumber,
    required this.status,
    required this.isStoreOrder,
    this.isBulkPickup = false,
    required this.paymentMethod,
    required this.paymentStatus,
    required this.subtotal,
    required this.discount,
    required this.deliveryFee,
    required this.gstAmount,
    required this.total,
    required this.lines,
    this.pickupDate,
    this.slot,
    this.storeName,
    this.storePhone,
    this.createdAt,
    this.estimatedDelivery,
    this.notes,
    this.invoiceNumber,
    this.hasInvoice = false,
    this.amountPaid = 0,
    this.balanceDue = 0,
    this.paymentState,
    this.address,
    this.timeline = const [],
    this.hasPartner = false,
    this.pickupStartedAt,
    this.showsOutForPickup = false,
  });

  final String id;
  final String orderNumber;
  final OrderStatus status;
  final bool isStoreOrder; // placed at the store counter (POS)
  final bool isBulkPickup; // Schedule Pickup: counted and billed at the store after pickup
  final String paymentMethod;
  final String paymentStatus;
  final double subtotal;
  final double discount;
  final double deliveryFee;
  final double gstAmount;
  final double total;
  final List<OrderLine> lines;
  final String? pickupDate;
  final String? slot;
  final String? storeName;
  final String? storePhone;
  final DateTime? createdAt;
  final String? estimatedDelivery;
  final String? notes;
  final String? invoiceNumber;
  final bool hasInvoice; // an issued invoice the customer can open (detail only)
  final double amountPaid; // detail only
  final double balanceDue; // detail only
  final String? paymentState; // unpaid | partially_paid | paid | overpaid | refunded (detail only)
  final OrderAddress? address; // detail only
  final List<TimelineEvent> timeline; // detail only
  final bool hasPartner; // a pickup partner is assigned
  final DateTime? pickupStartedAt; // when the partner left to collect the clothes
  final bool showsOutForPickup; // servers before "out for pickup" don't have that step

  /// Tracker steps that apply to this order
  List<OrderStatus> get steps {
    if (isStoreOrder) return OrderStatus.storeSteps;
    final all = status == OrderStatus.readyForPickup || status == OrderStatus.collected ? OrderStatus.collectionSteps : OrderStatus.trackerSteps;
    return showsOutForPickup ? all : all.where((s) => s != OrderStatus.outForPickup).toList();
  }

  /// Where the order is in [steps]
  int get stepIndex => status == OrderStatus.pending ? 0 : steps.indexOf(status).clamp(0, steps.length - 1);

  int get itemCount => lines.fold(0, (sum, l) => sum + (l.pieces > 0 ? l.pieces : l.quantity));

  /// A bulk pickup that hasn't been counted and billed yet
  bool get awaitingBill => isBulkPickup && total <= 0;

  /// An online-payment order with an amount that isn't paid yet: a billed bulk pickup, or an app order whose
  /// Razorpay payment failed or was cancelled (POST /bookings/:id/pay starts a new payment for the same total)
  bool get canPayOnline =>
      !isStoreOrder && !awaitingBill && total > 0 && (paymentMethod == 'upi' || paymentMethod == 'card') && paymentStatus != 'paid' && status != OrderStatus.cancelled;

  /// What is left to pay: the balance after a part payment
  double get amountDue => balanceDue > 0 ? balanceDue : total;

  /// The customer may cancel an online order until it's on the way to be picked up (the backend's rule)
  bool get canCancel => !isStoreOrder && (status == OrderStatus.pending || status == OrderStatus.confirmed);

  /// Items that can go back into the cart (custom store items have no catalogue id; bulk pickups are booked again
  /// with Schedule Pickup, not through the cart). The cart has no service: a Dry Cleaning line would come back as
  /// the default service at its price, so those lines stay out too. Clothes billed by weight are priced at the store.
  List<OrderLine> get reorderable => isBulkPickup ? const [] : lines.where((l) => l.itemId != null && l.serviceName == null && !l.weighed).toList();

  /// Services of the catalogue items Reorder leaves out, to tell the customer ("Dry Cleaning")
  List<String> get servicesNotReordered =>
      isBulkPickup ? const [] : {for (final l in lines) if (l.itemId != null) ?(l.weighed ? 'Weighed' : l.serviceName)}.toList();

  String get paymentLabel {
    final method = switch (paymentMethod) {
      'cod' => 'Cash on delivery',
      'wallet' => 'Wallet',
      'upi' => inIndia ? 'UPI' : 'Online',
      'card' => 'Card',
      'cash' => 'Cash',
      _ => paymentMethod.isEmpty ? 'Payment' : paymentMethod[0].toUpperCase() + paymentMethod.substring(1),
    };
    final state = paymentState == 'partially_paid' ? 'Part paid' : switch (paymentStatus) {
      'paid' => 'Paid',
      'refunded' => 'Refunded',
      'failed' => 'Failed',
      _ => paymentMethod == 'cod' ? 'Pay on delivery' : (awaitingBill ? 'Pay after billing' : 'Pending'),
    };
    return '$method · $state';
  }

  factory Order.fromJson(Map<String, dynamic> json) => Order(
        id: json['id'] as String,
        orderNumber: json['orderNumber'] as String? ?? '',
        status: json['status'] == 'pickup_scheduled' && json['pickupStartedAt'] != null ? OrderStatus.outForPickup : OrderStatus.from(json['status'] as String?),
        isStoreOrder: json['orderType'] == 'offline',
        isBulkPickup: json['bookingType'] == 'bulk_pickup',
        paymentMethod: json['paymentMethod'] as String? ?? '',
        paymentStatus: json['paymentStatus'] as String? ?? 'pending',
        subtotal: toDouble(json['subtotal']),
        discount: toDouble(json['discount']),
        deliveryFee: toDouble(json['deliveryFee']),
        gstAmount: toDouble(json['gstAmount']),
        total: toDouble(json['total']),
        lines: ((json['items'] as List?) ?? const []).cast<Map<String, dynamic>>().map(OrderLine.fromJson).toList(),
        pickupDate: json['pickupDate'] as String?,
        slot: json['timeSlot'] is Map ? json['timeSlot']['label'] as String? : json['timeSlot'] as String?,
        storeName: json['location'] is Map ? json['location']['name'] as String? : null,
        storePhone: json['location'] is Map ? json['location']['phone'] as String? : null,
        createdAt: DateTime.tryParse(json['created_at'] as String? ?? json['createdAt'] as String? ?? ''),
        estimatedDelivery: json['estimatedDeliveryDate'] as String?,
        notes: json['notes'] as String?,
        invoiceNumber: (json['invoice'] is Map ? json['invoice']['invoiceNumber'] as String? : null) ?? json['invoiceNumber'] as String?,
        hasInvoice: json['invoice'] is Map,
        amountPaid: json['payment'] is Map ? toDouble(json['payment']['amountPaid']) : 0,
        balanceDue: json['payment'] is Map ? toDouble(json['payment']['balanceDue']) : 0,
        paymentState: json['payment'] is Map ? json['payment']['paymentState'] as String? : null,
        address: json['address'] is Map<String, dynamic> ? OrderAddress.fromJson(json['address'] as Map<String, dynamic>) : null,
        timeline: ((json['timeline'] as List?) ?? const []).cast<Map<String, dynamic>>().map(TimelineEvent.fromJson).toList(),
        hasPartner: json['driverId'] != null,
        pickupStartedAt: DateTime.tryParse(json['pickupStartedAt'] as String? ?? ''),
        showsOutForPickup: json.containsKey('pickupStartedAt'),
      );
}

class OrderPage {
  const OrderPage({required this.orders, required this.page, required this.totalPages});

  final List<Order> orders;
  final int page;
  final int totalPages;

  bool get hasMore => page < totalPages;
}

class OrdersRepository {
  OrdersRepository(this._dio);

  final Dio _dio;

  Future<T> _call<T>(Future<T> Function() request) async {
    try {
      return await request();
    } catch (e) {
      throw ApiException.from(e);
    }
  }

  Future<OrderPage> list({int page = 1, int limit = 20}) => _call(() async {
        final data = unwrap<Map<String, dynamic>>(await _dio.get<dynamic>('/bookings', queryParameters: {'page': page, 'limit': limit}));
        return OrderPage(
          orders: ((data['bookings'] as List?) ?? const []).cast<Map<String, dynamic>>().map(Order.fromJson).toList(),
          page: (data['page'] as num?)?.toInt() ?? page,
          totalPages: (data['totalPages'] as num?)?.toInt() ?? page,
        );
      });

  Future<Order> detail(String id) => _call(() async => Order.fromJson(unwrap<Map<String, dynamic>>(await _dio.get<dynamic>('/bookings/$id'))));

  /// A short-lived link to the order's invoice page (view, save as PDF, print or share).
  Future<String> invoiceUrl(String id) =>
      _call(() async => unwrap<Map<String, dynamic>>(await _dio.get<dynamic>('/bookings/$id/invoice-link'))['url'] as String);

  /// Returns the backend's message ("Booking cancelled. ₹420 refunded to your wallet").
  Future<String> cancel(String id) => _call(() async {
        final res = await _dio.patch<dynamic>('/bookings/$id/cancel');
        return (res.data as Map<String, dynamic>)['message'] as String? ?? 'Order cancelled';
      });
}

final ordersRepositoryProvider = Provider<OrdersRepository>((ref) => OrdersRepository(ref.watch(dioProvider)));

/// All of the customer's orders, newest first, a page at a time (the tabs filter them on the phone).
class OrdersController extends AsyncNotifier<OrderPage> {
  @override
  Future<OrderPage> build() => ref.read(ordersRepositoryProvider).list();

  bool _loadingMore = false;

  Future<void> loadMore() async {
    final current = state.value;
    if (current == null || !current.hasMore || _loadingMore) return;
    _loadingMore = true;
    try {
      final next = await ref.read(ordersRepositoryProvider).list(page: current.page + 1);
      state = AsyncData(OrderPage(orders: [...current.orders, ...next.orders], page: next.page, totalPages: next.totalPages));
    } finally {
      _loadingMore = false;
    }
  }
}

final ordersProvider = AsyncNotifierProvider.autoDispose<OrdersController, OrderPage>(OrdersController.new);

/// The latest orders, for the live-order and order-again cards on Home. A failure just hides those cards.
/// Separate from [ordersProvider] so that My orders still loads fresh each time it opens.
final recentOrdersProvider = FutureProvider.autoDispose<List<Order>>((ref) async {
  try {
    return (await ref.watch(ordersRepositoryProvider).list(limit: 10)).orders;
  } catch (_) {
    return const [];
  }
});

final orderDetailProvider = FutureProvider.autoDispose.family<Order, String>((ref, id) => ref.watch(ordersRepositoryProvider).detail(id));
