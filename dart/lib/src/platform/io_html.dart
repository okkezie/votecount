import 'dart:html' as html;
import 'io_interface.dart';

class WebPlatform implements PlatformInterface {
  @override
  bool get isWeb => true;

  @override
  Future<String?> readFile(String path) async {
    return html.window.localStorage[path];
  }

  @override
  Future<void> writeFile(String path, String content) async {
    html.window.localStorage[path] = content;
  }

  @override
  bool fileExistsSync(String path) => html.window.localStorage.containsKey(path);

  @override
  void createDirectorySync(String path) {}

  @override
  String getCurrentPath() => '/web';
}

PlatformInterface getPlatformInterfaceImpl() => WebPlatform();
