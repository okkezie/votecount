import 'dart:async';
import 'package:flutter/material.dart';
import 'package:voting_chain_sdk/voting_chain_sdk.dart';

class VotingProvider with ChangeNotifier {
  VotingChainSDK? _sdk;
  bool _initialized = false;
  List<SubmissionWithMeta> _submissions = [];
  bool _isSyncing = false;
  String? _initError;

  final Completer<void> _sdkCompleter = Completer<void>();

  VotingProvider() {
    _initSDK();
  }

  bool get initialized => _initialized;
  List<SubmissionWithMeta> get submissions => _submissions;
  bool get isSyncing => _isSyncing;
  String? get initError => _initError;

  Future<void> get sdkReady => _sdkCompleter.future;

  Future<void> _initSDK() async {
    try {
      final sdk = VotingChainSDK();
      _sdk = sdk;
      await sdk.ready;

      _sdk!.on(VotingEventTypes.newBlock, (block) {
        _updateResults();
      });

      _sdk!.on(VotingEventTypes.chainUpdated, (block) {
        _updateResults();
      });

      _sdk!.on(VotingEventTypes.syncComplete, (_) {
        _isSyncing = false;
        notifyListeners();
      });

      _initialized = true;
      _updateResults();
      
      _startP2PAsync();
      _sdkCompleter.complete();
    } catch (e) {
      print('SDK Init Error: $e');
      _initError = e.toString();
      _initialized = true;
      notifyListeners();
      if (!_sdkCompleter.isCompleted) {
        _sdkCompleter.complete();
      }
    }
  }

  Future<void> _startP2PAsync() async {
    try {
      await _sdk!.startP2P();
      syncWithPeers();
    } catch (e) {
      print('P2P Start Error: $e');
    }
  }

  void _updateResults() {
    if (!_initialized || _sdk == null) return;
    try {
      final results = _sdk!.getResults('default');
      _submissions = results.submissions;
      notifyListeners();
    } catch (e) {
      print('Update results error: $e');
    }
  }

  Future<void> syncWithPeers() async {
    if (!_initialized || _sdk == null) return;
    _isSyncing = true;
    notifyListeners();
    try {
      await _sdk!.syncWithPeers();
    } catch (e) {
      print('Sync error: $e');
    } finally {
      _isSyncing = false;
      notifyListeners();
    }
  }

  Future<void> submitResult({
    required String stateId,
    required String electionId,
    required String office,
    required List<PartyVote> partyVotes,
    required int totalVotes,
    required int invalidVotes,
  }) async {
    if (!_sdkCompleter.isCompleted) await sdkReady;
    if (_sdk == null) throw Exception('Provider not initialized');
    
    final body = SubmissionBody(
      stateId: stateId,
      pollingUnitId: 'default',
      electionId: electionId,
      office: office,
      partyVotes: partyVotes,
      totalVotes: totalVotes,
      invalidVotes: invalidVotes,
    );

    await _sdk!.submitResult(body, unitId: 'default');
    _updateResults();
  }

  Future<void> vote(String submissionId, int value) async {
    if (!_sdkCompleter.isCompleted) await sdkReady;
    if (_sdk == null) throw Exception('Provider not initialized');
    
    await _sdk!.voteOnSubmission(submissionId, value);
    _updateResults();
  }
}
