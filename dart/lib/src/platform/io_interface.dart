abstract class PlatformInterface {
  bool get isWeb;
  Future<String?> readFile(String path);
  Future<void> writeFile(String path, String content);
  bool fileExistsSync(String path);
  void createDirectorySync(String path);
  String getCurrentPath();
}

PlatformInterface getPlatformInterface() => throw UnsupportedError('Cannot create platform interface');
