import 'io_interface.dart';
import 'io_io.dart' if (dart.library.html) 'io_web.dart';

export 'io_interface.dart';

PlatformInterface getPlatformInterface() => getPlatformInterfaceImpl();
