import 'dart:io';
import 'io_interface.dart';

class IoPlatform implements PlatformInterface {
  @override
  bool get isWeb => false;

  @override
  Future<String?> readFile(String path) async {
    final file = File(path);
    if (await file.exists()) {
      return await file.readAsString();
    }
    return null;
  }

  @override
  Future<void> writeFile(String path, String content) async {
    final file = File(path);
    await file.writeAsString(content);
  }

  @override
  bool fileExistsSync(String path) => File(path).existsSync();

  @override
  void createDirectorySync(String path) {
    final dir = Directory(path);
    if (!dir.existsSync()) {
      dir.createSync(recursive: true);
    }
  }

  @override
  String getCurrentPath() => Directory.current.path;
}

PlatformInterface getPlatformInterfaceImpl() => IoPlatform();
