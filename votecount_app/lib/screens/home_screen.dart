import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/voting_provider.dart';
import 'submit_result_screen.dart';

class HomeScreen extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text('Voting Chain'),
        actions: [
          IconButton(
            icon: Icon(Icons.sync),
            onPressed: () {
              context.read<VotingProvider>().syncWithPeers();
            },
          ),
        ],
      ),
      body: Consumer<VotingProvider>(
        builder: (context, provider, child) {
          if (!provider.initialized) {
            return Center(child: CircularProgressIndicator());
          }

          if (provider.submissions.isEmpty) {
            return Center(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  if (provider.isSyncing) CircularProgressIndicator(),
                  Text('No submissions found.'),
                  ElevatedButton(
                    onPressed: () => provider.syncWithPeers(),
                    child: Text('Sync Now'),
                  )
                ],
              ),
            );
          }

          return ListView.builder(
            itemCount: provider.submissions.length,
            itemBuilder: (context, index) {
              final subMeta = provider.submissions[index];
              final sub = subMeta.submission;
              return Card(
                margin: EdgeInsets.all(8.0),
                child: ExpansionTile(
                  title: Text('${sub.office} - ${sub.stateId}'),
                  subtitle: Text('ID: ${sub.id.substring(0, 8)}... | Net Score: ${subMeta.netScore}'),
                  trailing: subMeta.verified == true 
                      ? Icon(Icons.verified, color: Colors.green) 
                      : Icon(Icons.pending, color: Colors.orange),
                  children: [
                    Padding(
                      padding: EdgeInsets.all(16.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text('Election: ${sub.electionId}'),
                          SizedBox(height: 10),
                          Text('Party Votes:', style: TextStyle(fontWeight: FontWeight.bold)),
                          ...sub.partyVotes.map((pv) => Text('${pv.party}: ${pv.votes}')),
                          Divider(),
                          Text('Total: ${sub.totalVotes} | Invalid: ${sub.invalidVotes}'),
                          SizedBox(height: 10),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                            children: [
                              ElevatedButton.icon(
                                icon: Icon(Icons.thumb_up),
                                label: Text('Upvote'),
                                onPressed: () => provider.vote(sub.id, 1),
                              ),
                              ElevatedButton.icon(
                                icon: Icon(Icons.thumb_down),
                                label: Text('Downvote'),
                                onPressed: () => provider.vote(sub.id, -1),
                              ),
                            ],
                          )
                        ],
                      ),
                    )
                  ],
                ),
              );
            },
          );
        },
      ),
      floatingActionButton: FloatingActionButton(
        onPressed: () {
          Navigator.push(
            context,
            MaterialPageRoute(builder: (context) => SubmitResultScreen()),
          );
        },
        child: Icon(Icons.add),
        tooltip: 'Submit Result',
      ),
    );
  }
}
