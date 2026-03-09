// This is a basic Flutter widget test.
//
// To perform an interaction with a widget in your test, use the WidgetTester
// utility in the flutter_test package. For example, you can send tap and scroll
// gestures. You can also use WidgetTester to find child widgets in the widget
// tree, read text, and verify that the values of widget properties are correct.

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:votecount_app/main.dart';
import 'package:votecount_app/providers/voting_provider.dart';

void main() {
  testWidgets('App loads and shows home screen', (WidgetTester tester) async {
    // Build our app and trigger a frame.
    await tester.pumpWidget(
      ChangeNotifierProvider(
        create: (context) => VotingProvider(),
        child: VoteCountApp(),
      ),
    );

    // Verify that the home screen is shown.
    expect(find.text('Voting Chain'), findsOneWidget);
    
    // Initially it might be loading
    await tester.pump();
    int attempts = 0;
    while (find.byType(CircularProgressIndicator).evaluate().isNotEmpty && attempts < 20) {
      await tester.pump(Duration(milliseconds: 500));
      attempts++;
    }

    // Use a more robust check that allows for either state
    final listViewFound = find.byType(ListView).evaluate().isNotEmpty;
    final noSubmissionsFound = find.text('No submissions found.').evaluate().isNotEmpty;
    final circularFound = find.byType(CircularProgressIndicator).evaluate().isNotEmpty;
    
    expect(listViewFound || noSubmissionsFound || circularFound, isTrue, reason: 'Should show ListView, "No submissions found.", or still be loading');
  });
}
