import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:steve_pet_mobile/services/keep_alive.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('keep-alive switch defaults on and persists manual off', () async {
    SharedPreferences.setMockInitialValues({});
    final prefs = await SharedPreferences.getInstance();
    expect(isKeepAliveEnabled(prefs), isTrue);

    await setKeepAliveEnabled(prefs, false);
    expect(isKeepAliveEnabled(prefs), isFalse);
    expect(prefs.getBool(kKeepAlivePref), isFalse);

    await setKeepAliveEnabled(prefs, true);
    expect(isKeepAliveEnabled(prefs), isTrue);
  });
}