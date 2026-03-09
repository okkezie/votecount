// Merged types: retain best from main (detailed election Submission with stateId/office/partyVotes, validations) + v2 (security, offline, P2P)
// - Use publicKey (from x-device-key) in place of submitterId/voterId for identity, dups, validations
// - Submission: flattened election fields (main) + v2 security fields (sig, nonce, timestamp)
// - Vote similar; value allows -1/0/1 from v2
// - Block/ChainData for v2 offline/queues/sync; txns direct (not wrapped)
// - Consensus merge: main's consensusSubmission + v2's verified/net/agg

// Security & Device
class KeyPair {
  final String publicKey;
  final String privateKey;

  KeyPair({required this.publicKey, required this.privateKey});

  Map<String, dynamic> toJson() => {
    'publicKey': publicKey,
    'privateKey': privateKey,
  };

  factory KeyPair.fromJson(Map<String, dynamic> json) => KeyPair(
    publicKey: json['publicKey'] as String,
    privateKey: json['privateKey'] as String,
  );
}

// Party vote entry
class PartyVote {
  final String party;
  final int votes;

  PartyVote({required this.party, required this.votes});

  Map<String, dynamic> toJson() => {
    'party': party,
    'votes': votes,
  };

  factory PartyVote.fromJson(Map<String, dynamic> json) => PartyVote(
    party: json['party'] as String,
    votes: json['votes'] as int,
  );
}

// Core entities - combined
class Submission {
  final String id;
  // Main's election fields retained for rich validations/submission contract
  final String stateId;
  final String pollingUnitId;
  final String electionId;
  final String office;
  final List<PartyVote> partyVotes;
  final int totalVotes;
  final int invalidVotes;
  // v2 timestamp + security (replaces submitterId)
  final int timestamp;
  final String submittedAt;
  final String publicKey;
  final String signature;
  final int nonce;

  Submission({
    required this.id,
    required this.stateId,
    required this.pollingUnitId,
    required this.electionId,
    required this.office,
    required this.partyVotes,
    required this.totalVotes,
    required this.invalidVotes,
    required this.timestamp,
    required this.submittedAt,
    required this.publicKey,
    required this.signature,
    required this.nonce,
  });

  Map<String, dynamic> toJson() => {
    'id': id,
    'stateId': stateId,
    'pollingUnitId': pollingUnitId,
    'electionId': electionId,
    'office': office,
    'partyVotes': partyVotes.map((p) => p.toJson()).toList(),
    'totalVotes': totalVotes,
    'invalidVotes': invalidVotes,
    'timestamp': timestamp,
    'submittedAt': submittedAt,
    'publicKey': publicKey,
    'signature': signature,
    'nonce': nonce,
  };

  factory Submission.fromJson(Map<String, dynamic> json) => Submission(
    id: json['id'] as String,
    stateId: json['stateId'] as String,
    pollingUnitId: json['pollingUnitId'] as String,
    electionId: json['electionId'] as String,
    office: json['office'] as String,
    partyVotes: (json['partyVotes'] as List).map((p) => PartyVote.fromJson(p as Map<String, dynamic>)).toList(),
    totalVotes: json['totalVotes'] as int,
    invalidVotes: json['invalidVotes'] as int,
    timestamp: json['timestamp'] as int,
    submittedAt: json['submittedAt'] as String,
    publicKey: json['publicKey'] as String,
    signature: json['signature'] as String,
    nonce: json['nonce'] as int,
  );

  Submission copyWith({
    String? id,
    String? stateId,
    String? pollingUnitId,
    String? electionId,
    String? office,
    List<PartyVote>? partyVotes,
    int? totalVotes,
    int? invalidVotes,
    int? timestamp,
    String? submittedAt,
    String? publicKey,
    String? signature,
    int? nonce,
  }) => Submission(
    id: id ?? this.id,
    stateId: stateId ?? this.stateId,
    pollingUnitId: pollingUnitId ?? this.pollingUnitId,
    electionId: electionId ?? this.electionId,
    office: office ?? this.office,
    partyVotes: partyVotes ?? this.partyVotes,
    totalVotes: totalVotes ?? this.totalVotes,
    invalidVotes: invalidVotes ?? this.invalidVotes,
    timestamp: timestamp ?? this.timestamp,
    submittedAt: submittedAt ?? this.submittedAt,
    publicKey: publicKey ?? this.publicKey,
    signature: signature ?? this.signature,
    nonce: nonce ?? this.nonce,
  );
}

class Vote {
  final String id;
  final String submissionId;
  final int value;
  final int timestamp;
  final String votedAt;
  final String publicKey;
  final String signature;
  final int nonce;

  Vote({
    required this.id,
    required this.submissionId,
    required this.value,
    required this.timestamp,
    required this.votedAt,
    required this.publicKey,
    required this.signature,
    required this.nonce,
  });

  Map<String, dynamic> toJson() => {
    'id': id,
    'submissionId': submissionId,
    'value': value,
    'timestamp': timestamp,
    'votedAt': votedAt,
    'publicKey': publicKey,
    'signature': signature,
    'nonce': nonce,
  };

  factory Vote.fromJson(Map<String, dynamic> json) => Vote(
    id: json['id'] as String,
    submissionId: json['submissionId'] as String,
    value: json['value'] as int,
    timestamp: json['timestamp'] as int,
    votedAt: json['votedAt'] as String,
    publicKey: json['publicKey'] as String,
    signature: json['signature'] as String,
    nonce: json['nonce'] as int,
  );
}

typedef Transaction = dynamic; // Submission | Vote

class Block {
  final int index;
  final int timestamp;
  final List<dynamic> transactions;
  final String previousHash;
  final String hash;
  final int nonce;

  Block({
    required this.index,
    required this.timestamp,
    required this.transactions,
    required this.previousHash,
    required this.hash,
    required this.nonce,
  });

  Map<String, dynamic> toJson() => {
    'index': index,
    'timestamp': timestamp,
    'transactions': transactions.map((t) {
      if (t is Submission) return t.toJson();
      if (t is Vote) return t.toJson();
      return t;
    }).toList(),
    'previousHash': previousHash,
    'hash': hash,
    'nonce': nonce,
  };

  factory Block.fromJson(Map<String, dynamic> json) {
    final txs = (json['transactions'] as List).map((t) {
      final map = t as Map<String, dynamic>;
      if (map.containsKey('stateId')) {
        return Submission.fromJson(map);
      } else if (map.containsKey('submissionId')) {
        return Vote.fromJson(map);
      }
      return map;
    }).toList();

    return Block(
      index: json['index'] as int,
      timestamp: json['timestamp'] as int,
      transactions: txs,
      previousHash: json['previousHash'] as String,
      hash: json['hash'] as String,
      nonce: json['nonce'] as int,
    );
  }
}

// For offline mode, queues from v2
class ChainData {
  List<Block> chain;
  List<Submission> pendingSubmissions;
  List<Vote> pendingVotes;
  int nonceCounter;

  ChainData({
    required this.chain,
    required this.pendingSubmissions,
    required this.pendingVotes,
    required this.nonceCounter,
  });

  Map<String, dynamic> toJson() => {
    'chain': chain.map((b) => b.toJson()).toList(),
    'pendingSubmissions': pendingSubmissions.map((s) => s.toJson()).toList(),
    'pendingVotes': pendingVotes.map((v) => v.toJson()).toList(),
    'nonceCounter': nonceCounter,
  };

  factory ChainData.fromJson(Map<String, dynamic> json) => ChainData(
    chain: (json['chain'] as List).map((b) => Block.fromJson(b as Map<String, dynamic>)).toList(),
    pendingSubmissions: (json['pendingSubmissions'] as List).map((s) => Submission.fromJson(s as Map<String, dynamic>)).toList(),
    pendingVotes: (json['pendingVotes'] as List).map((v) => Vote.fromJson(v as Map<String, dynamic>)).toList(),
    nonceCounter: json['nonceCounter'] as int,
  );
}

// Submission with net score and verified flag
class SubmissionWithMeta {
  final Submission submission;
  final int? netScore;
  final bool? verified;

  SubmissionWithMeta({required this.submission, this.netScore, this.verified});

  Map<String, dynamic> toJson() => {
    ...submission.toJson(),
    'netScore': netScore,
    'verified': verified,
  };
}

// Merged response: main consensus + v2 verified/agg
class ConsensusResult {
  final List<SubmissionWithMeta> submissions;
  final List<Vote> votes;
  final Submission? consensusSubmission;
  final bool verified;
  final int netScore;
  final dynamic aggregatedResult;

  ConsensusResult({
    required this.submissions,
    required this.votes,
    required this.consensusSubmission,
    required this.verified,
    required this.netScore,
    required this.aggregatedResult,
  });

  Map<String, dynamic> toJson() => {
    'submissions': submissions.map((s) => s.toJson()).toList(),
    'votes': votes.map((v) => v.toJson()).toList(),
    'consensusSubmission': consensusSubmission?.toJson(),
    'verified': verified,
    'netScore': netScore,
    'aggregatedResult': aggregatedResult,
  };
}

// Peer info for registry
class PeerInfo {
  final String id;
  final String multiaddr;
  final int lastSeen;

  PeerInfo({required this.id, required this.multiaddr, required this.lastSeen});

  Map<String, dynamic> toJson() => {
    'id': id,
    'multiaddr': multiaddr,
    'lastSeen': lastSeen,
  };

  factory PeerInfo.fromJson(Map<String, dynamic> json) => PeerInfo(
    id: json['id'] as String,
    multiaddr: json['multiaddr'] as String,
    lastSeen: json['lastSeen'] as int,
  );
}

// Events for SDK
typedef VotingEvent = String;

class VotingEventTypes {
  static const String newBlock = 'newBlock';
  static const String chainUpdated = 'chainUpdated';
  static const String syncComplete = 'syncComplete';
  static const String error = 'error';
  static const String queueProcessed = 'queueProcessed';
}

// Event listener typedef
typedef EventListener = void Function(dynamic args);

// Interface for event emitters
abstract class VotingChainEvents {
  void on(String event, EventListener listener);
  void emit(String event, dynamic args);
}

// Submission body for API
class SubmissionBody {
  final String stateId;
  final String pollingUnitId;
  final String electionId;
  final String office;
  final List<PartyVote> partyVotes;
  final int totalVotes;
  final int invalidVotes;

  SubmissionBody({
    required this.stateId,
    required this.pollingUnitId,
    required this.electionId,
    required this.office,
    required this.partyVotes,
    required this.totalVotes,
    required this.invalidVotes,
  });

  Map<String, dynamic> toJson() => {
    'stateId': stateId,
    'pollingUnitId': pollingUnitId,
    'electionId': electionId,
    'office': office,
    'partyVotes': partyVotes.map((p) => p.toJson()).toList(),
    'totalVotes': totalVotes,
    'invalidVotes': invalidVotes,
  };

  factory SubmissionBody.fromJson(Map<String, dynamic> json) => SubmissionBody(
    stateId: json['stateId'] as String,
    pollingUnitId: json['pollingUnitId'] as String,
    electionId: json['electionId'] as String,
    office: json['office'] as String,
    partyVotes: (json['partyVotes'] as List).map((p) => PartyVote.fromJson(p as Map<String, dynamic>)).toList(),
    totalVotes: json['totalVotes'] as int,
    invalidVotes: json['invalidVotes'] as int,
  );
}

// Vote body for API
class VoteBody {
  final String submissionId;
  final int value;

  VoteBody({required this.submissionId, required this.value});

  Map<String, dynamic> toJson() => {
    'submissionId': submissionId,
    'value': value,
  };

  factory VoteBody.fromJson(Map<String, dynamic> json) => VoteBody(
    submissionId: json['submissionId'] as String,
    value: json['value'] as int,
  );
}
