import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';

double _toDouble(Object? v) => v is num ? v.toDouble() : double.tryParse('${v ?? ''}') ?? 0;

/// A service the store offers (Laundry, Dry Cleaning, Steam Ironing…). Partners pick one per garment; the store prices it.
class PartnerService {
  const PartnerService({required this.id, required this.name, this.isDefault = false});

  final String id;
  final String name;
  final bool isDefault;

  factory PartnerService.fromJson(Map<String, dynamic> json) =>
      PartnerService(id: json['id'] as String, name: json['name'] as String? ?? 'Service', isDefault: json['isDefault'] == true);
}

/// A garment from the catalogue (no price: partners don't price garments).
class CatalogueItem {
  const CatalogueItem({required this.id, required this.name, this.category});

  final String id;
  final String name;
  final String? category;

  factory CatalogueItem.fromJson(Map<String, dynamic> json) =>
      CatalogueItem(id: json['id'] as String, name: json['name'] as String? ?? 'Garment', category: json['category'] as String?);
}

class PartnerCatalogue {
  const PartnerCatalogue({required this.services, required this.items});

  final List<PartnerService> services;
  final List<CatalogueItem> items;

  PartnerService? get defaultService => services.where((s) => s.isDefault).firstOrNull ?? services.firstOrNull;
  String serviceName(String? id) => services.where((s) => s.id == id).firstOrNull?.name ?? defaultService?.name ?? 'Service';
}

/// GET /drivers/catalogue
final partnerCatalogueProvider = FutureProvider.autoDispose<PartnerCatalogue>((ref) async {
  try {
    final data = unwrap<Map<String, dynamic>>(await ref.read(dioProvider).get<dynamic>('/drivers/catalogue'));
    return PartnerCatalogue(
      services: ((data['services'] as List?) ?? const []).cast<Map<String, dynamic>>().map(PartnerService.fromJson).toList(),
      items: ((data['items'] as List?) ?? const []).cast<Map<String, dynamic>>().map(CatalogueItem.fromJson).toList(),
    );
  } catch (e) {
    throw ApiException.from(e);
  }
});

/// One garment line the partner records at pickup: what it is, the service, how many, any remark.
class PickupLine {
  PickupLine({this.itemId, required this.name, this.serviceId, this.quantity = 1, this.remarks = ''});

  final String? itemId;
  final String name;
  String? serviceId;
  int quantity;
  String remarks;

  Map<String, dynamic> toJson() => {
        'itemId': ?itemId,
        if (itemId == null) 'name': name,
        'serviceId': ?serviceId,
        'quantity': quantity,
        if (remarks.trim().isNotEmpty) 'remarks': remarks.trim(),
      };
}

/// GET /drivers/orders/:id/summary — the invoice and balance for a delivery.
class OrderSummary {
  const OrderSummary({
    this.invoiceNumber,
    this.invoiceTotal,
    this.totalGarments = 0,
    this.total = 0,
    this.amountPaid = 0,
    this.balanceDue = 0,
    this.paymentState = 'unpaid',
  });

  final String? invoiceNumber;
  final double? invoiceTotal;
  final int totalGarments;
  final double total;
  final double amountPaid;
  final double balanceDue;
  final String paymentState;

  bool get hasInvoice => invoiceNumber != null;

  String get paymentStateLabel => switch (paymentState) {
        'paid' => 'Paid',
        'partially_paid' => 'Part paid',
        'overpaid' => 'Paid (credit due)',
        'refunded' => 'Refunded',
        _ => 'Unpaid',
      };

  factory OrderSummary.fromJson(Map<String, dynamic> json) {
    final invoice = (json['invoice'] as Map?)?.cast<String, dynamic>();
    return OrderSummary(
      invoiceNumber: invoice?['invoiceNumber'] as String?,
      invoiceTotal: invoice == null ? null : _toDouble(invoice['total']),
      totalGarments: (json['totalGarments'] as num?)?.toInt() ?? 0,
      total: _toDouble(json['total']),
      amountPaid: _toDouble(json['amountPaid']),
      balanceDue: _toDouble(json['balanceDue']),
      paymentState: json['paymentState'] as String? ?? 'unpaid',
    );
  }
}

final orderSummaryProvider = FutureProvider.autoDispose.family<OrderSummary, String>((ref, orderId) async {
  try {
    return OrderSummary.fromJson(unwrap<Map<String, dynamic>>(await ref.read(dioProvider).get<dynamic>('/drivers/orders/$orderId/summary')));
  } catch (e) {
    throw ApiException.from(e);
  }
});
