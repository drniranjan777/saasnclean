import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/api.dart';
import '../config/env.dart';
import '../utils/format.dart';

/// A client of ours: its Company Code, name and own server.
class Company {
  const Company({required this.code, required this.name, required this.apiUrl});
  final String code;
  final String name;
  final String apiUrl;

  static Company? from(Object? json) {
    final m = asMap(json);
    final c = Company(code: str(m['code']), name: str(m['name']), apiUrl: str(m['apiUrl']));
    return c.code.isEmpty || c.apiUrl.isEmpty ? null : c;
  }

  Map<String, dynamic> toJson() => {'code': code, 'name': name, 'apiUrl': apiUrl};
}

const _key = 'owner_company';

/// The company last signed in to; its server is the one the app talks to. Null without Company Codes.
Company? savedCompany(SharedPreferences prefs) {
  if (!Env.usesCompanyCode) return null;
  try {
    return Company.from(jsonDecode(prefs.getString(_key) ?? 'null'));
  } catch (_) {
    return null;
  }
}

Future<void> saveCompany(SharedPreferences prefs, Company c) => prefs.setString(_key, jsonEncode(c.toJson()));

/// From now on the app talks to this company's server.
void useCompany(Company c) {
  Server.apiBaseUrl = c.apiUrl;
  Server.name = c.name;
}

/// Looks a Company Code up in the company directory (laundry-directory).
class CompanyDirectory {
  CompanyDirectory([Dio? dio]) : _dio = dio ?? Dio(BaseOptions(baseUrl: Env.directoryUrl, connectTimeout: const Duration(seconds: 15), receiveTimeout: const Duration(seconds: 15)));
  final Dio _dio;

  Future<Company> find(String code) async {
    try {
      final res = await _dio.get<dynamic>('/clients/${Uri.encodeComponent(code.trim().toUpperCase())}');
      final c = Company.from(asMap(res.data)['data']);
      if (c == null) throw ApiException("Can't check the Company Code right now. Please try again.");
      return c;
    } catch (e) {
      throw ApiException.from(e);
    }
  }
}

final companyDirectoryProvider = Provider<CompanyDirectory>((ref) => CompanyDirectory());
