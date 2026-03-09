import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:voting_chain_sdk/voting_chain_sdk.dart';
import '../providers/voting_provider.dart';

class SubmitResultScreen extends StatefulWidget {
  @override
  _SubmitResultScreenState createState() => _SubmitResultScreenState();
}

class _SubmitResultScreenState extends State<SubmitResultScreen> {
  final _formKey = GlobalKey<FormState>();
  final _stateIdController = TextEditingController(text: 'Lagos');
  final _electionIdController = TextEditingController(text: 'GEN-2024');
  final _officeController = TextEditingController(text: 'President');
  final _totalVotesController = TextEditingController();
  final _invalidVotesController = TextEditingController();

  final List<TextEditingController> _partyControllers = [
    TextEditingController(text: 'APC'),
    TextEditingController(text: 'PDP'),
    TextEditingController(text: 'LP'),
  ];
  final List<TextEditingController> _voteControllers = [
    TextEditingController(),
    TextEditingController(),
    TextEditingController(),
  ];

  @override
  void dispose() {
    _stateIdController.dispose();
    _electionIdController.dispose();
    _officeController.dispose();
    _totalVotesController.dispose();
    _invalidVotesController.dispose();
    for (var c in _partyControllers) c.dispose();
    for (var c in _voteControllers) c.dispose();
    super.dispose();
  }

  void _submit() async {
    if (_formKey.currentState!.validate()) {
      final List<PartyVote> partyVotes = [];
      for (int i = 0; i < _partyControllers.length; i++) {
        partyVotes.add(PartyVote(
          party: _partyControllers[i].text,
          votes: int.parse(_voteControllers[i].text),
        ));
      }

      // Show loading indicator
      showDialog(
        context: context,
        barrierDismissible: false,
        builder: (context) => Center(child: CircularProgressIndicator()),
      );

      try {
        await context.read<VotingProvider>().submitResult(
          stateId: _stateIdController.text,
          electionId: _electionIdController.text,
          office: _officeController.text,
          partyVotes: partyVotes,
          totalVotes: int.parse(_totalVotesController.text),
          invalidVotes: int.parse(_invalidVotesController.text),
        );
        
        if (mounted) {
          Navigator.pop(context); // Pop loading
          Navigator.pop(context); // Pop screen
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Result submitted successfully')),
          );
        }
      } catch (e) {
        if (mounted) {
          Navigator.pop(context); // Pop loading
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Error: ${e.toString()}')),
          );
        }
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('Submit Result')),
      body: Form(
        key: _formKey,
        child: ListView(
          padding: EdgeInsets.all(16.0),
          children: [
            TextFormField(
              controller: _stateIdController,
              decoration: InputDecoration(labelText: 'State ID'),
              validator: (v) => v!.isEmpty ? 'Required' : null,
            ),
            TextFormField(
              controller: _electionIdController,
              decoration: InputDecoration(labelText: 'Election ID'),
              validator: (v) => v!.isEmpty ? 'Required' : null,
            ),
            TextFormField(
              controller: _officeController,
              decoration: InputDecoration(labelText: 'Office'),
              validator: (v) => v!.isEmpty ? 'Required' : null,
            ),
            SizedBox(height: 20),
            Text('Party Votes', style: TextStyle(fontWeight: FontWeight.bold)),
            ...List.generate(_partyControllers.length, (index) {
              return Row(
                children: [
                  Expanded(
                    child: TextFormField(
                      controller: _partyControllers[index],
                      decoration: InputDecoration(labelText: 'Party'),
                    ),
                  ),
                  SizedBox(width: 10),
                  Expanded(
                    child: TextFormField(
                      controller: _voteControllers[index],
                      decoration: InputDecoration(labelText: 'Votes'),
                      keyboardType: TextInputType.number,
                      validator: (v) => v!.isEmpty ? 'Required' : null,
                    ),
                  ),
                ],
              );
            }),
            SizedBox(height: 20),
            TextFormField(
              controller: _invalidVotesController,
              decoration: InputDecoration(labelText: 'Invalid Votes'),
              keyboardType: TextInputType.number,
              validator: (v) => v!.isEmpty ? 'Required' : null,
            ),
            TextFormField(
              controller: _totalVotesController,
              decoration: InputDecoration(labelText: 'Total Votes'),
              keyboardType: TextInputType.number,
              validator: (v) => v!.isEmpty ? 'Required' : null,
            ),
            SizedBox(height: 30),
            ElevatedButton(
              onPressed: _submit,
              child: Text('Submit to Blockchain'),
            ),
          ],
        ),
      ),
    );
  }
}
