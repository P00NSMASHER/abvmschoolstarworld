// Original practice. Detection, source proof, sibling checks and withdrawal
// go through the same registry as the other teacher-linked skills.
function item(type, prompt, answer, other, explanation, hint) {
  const dok = {direct: 1, transfer: 2, reasoning: 3}[type];
  return {questionType: type, prompt, choices: [answer, ...other], answer,
    explanation, hint, dok, difficulty: Math.max(2, dok)};
}
function family(id, subject, label, pattern, standard, domain, notes, questions) {
  return Object.freeze({
    id, subject, label, patternSource: pattern.source, patternFlags: 'i',
    standards: [standard], domain, sourcePriority: subject === 'Math' ? ['Tests'] :
      subject === 'Spelling / Handwriting' ? ['Weekly Spelling List','Tests'] : ['Reading Work','Tests'],
    studyNotes: [...notes, 'These are original ABVM examples and practice questions.'],
    teachCard: notes, assessmentPatterns: [pattern.source],
    featureFlag: 'curriculum-family:' + id + '-v1',
    rolloutStatus: 'CANDIDATE', enabledByDefault: false, strictSourceReviewRequired: true,
    minimumSemanticVariants: 8, requiredQuestionTypes: ['direct','transfer','reasoning'],
    baseQuestion: questions[0], supplementalQuestions: questions.slice(1),
  });
}
const reading = 'Reading / ELA';

export const READING_AND_GRAPH_FAMILIES = [
  family('math-graphs', 'Math', 'Reading graphs', /\bgraphs?\b/, 'CCSS.2.MD.D.10', 'Measurement and data', [
    'Read the title and labels first. On a picture graph, check how many votes each picture stands for.',
    'A bar that ends at 6 shows six votes. To compare 6 votes with 4 votes, subtract 4 from 6. The difference is 2.',
  ], [
    item('direct', 'A pet graph shows 6 cats, 3 dogs and 2 fish. Which group has the most pets?', 'Cats', ['Dogs','Fish'], 'Six is greater than three and two.', 'Find the largest count.'),
    item('direct', 'The blue bar ends at 4 on a graph of favorite colors. How many children chose blue?', '4', ['3','5'], 'The end of the blue bar lines up with four votes.', 'Read the number at the end of the bar.'),
    item('direct', 'A graph shows 7 cars, 5 vans and 8 trucks. Which vehicle has the shortest bar?', 'Vans', ['Cars','Trucks'], 'Five is the smallest number, so the van bar is shortest.', 'Look for the smallest group.'),
    item('transfer', 'A picture graph uses one star for each book. Fox has 3 stars and Bear has 5. How many books did they read in all?', '8', ['2','7'], 'Adding the two rows gives 3 + 5 = 8 books.', 'Combine both rows.'),
    item('transfer', 'On a graph, 9 children chose swings and 4 chose slides. How many more chose swings?', '5', ['4','13'], 'The difference is 9 minus 4, or 5 children.', 'Count up from the smaller bar to the taller bar.'),
    item('transfer', 'A graph has 2 votes for pears. Three more children vote for pears. Where should the bar end now?', '5', ['3','6'], 'The two old votes and three new votes make five.', 'Start at the old count and move up for each new vote.'),
    item('reasoning', 'A graph shows 4 votes for soccer and 7 for tag. How could soccer tie tag?', 'Add 3 soccer votes.', ['Add 2 tag votes.','Add 4 soccer votes.'], 'Four plus three equals seven, so the bars would match.', 'A tie means the two bars end at the same number.'),
    item('reasoning', 'On a picture graph each leaf means one tree. A row of 6 leaves is labeled 5 trees. What needs fixing?', 'The label should say 6 trees.', ['The label should say 1 tree.','A leaf should mean 5 trees.'], 'Six leaves stand for six trees when each leaf counts once.', 'Use the key and count the pictures again.'),
  ]),
  family('grammar-verbs', reading, 'Verbs', /\bverbs?\b/, 'CCSS.L.2.1', 'Language', [
    'A verb can tell what someone or something does. In “The rabbit hops,” hops tells the action.',
    'Some verbs tell about being. In “The sky is blue,” is connects the sky to its color.',
  ], [
    item('direct', 'Which word is the verb in “The puppy barks loudly”?', 'barks', ['puppy','loudly'], 'Barks tells what the puppy does.', 'Look for the action.'),
    item('direct', 'In “Birds fly south,” which word shows an action?', 'fly', ['Birds','south'], 'Fly tells what the birds do.', 'Think about what the birds are doing.'),
    item('direct', 'Which word is the verb in “The water is cold”?', 'is', ['water','cold'], 'Is links the water to the word cold.', 'Find the word that connects the subject to its description.'),
    item('transfer', 'Which verb completes “The two frogs ___ into the pond”?', 'jump', ['green','pond'], 'Jump describes the action of the two frogs.', 'Choose something frogs can do.'),
    item('transfer', 'Choose the verb that tells about yesterday. “Yesterday we ___ to school.”', 'walked', ['walk','will walk'], 'Walked tells about an action that already happened.', 'Use the time clue at the start.'),
    item('transfer', 'Which word makes “The girl ___ a picture” a complete sentence?', 'paints', ['bright','paper'], 'Paints tells what the girl does to make the picture.', 'A sentence needs a verb.'),
    item('reasoning', 'Why is swims a verb in “A turtle swims slowly”?', 'It tells what the turtle does.', ['It names an animal.','It describes the color.'], 'Swims shows the action. Slowly tells how it happens.', 'Ask which word shows the movement.'),
    item('reasoning', 'In which sentence does the word play work as a verb?', 'We play outside.', ['The play was funny.','I saw a play.'], 'In “We play outside,” play tells what we do. A play can also be a show.', 'Look for the sentence where someone does the action.'),
  ]),
  family('long-e', 'Spelling / Handwriting', 'Long e', /\blong[ -]e\b/, 'CCSS.RF.2.3', 'Foundational reading', [
    'Listen for the letter name e. The words me, seed and team all have the long e sound.',
    'Long e can be spelled several ways. Look for ee in feet, ea in seat and a final y in baby.',
  ], [
    item('direct', 'Which word has the long e sound you hear in me?', 'seed', ['bed','sand'], 'Seed has the same long e sound as me.', 'Say the words slowly.'),
    item('direct', 'Which word spells long e with the letters ea?', 'team', ['tree','bread'], 'Team uses ea for long e. Bread has a short e sound.', 'Check the spelling and listen to the sound.'),
    item('direct', 'Which word ends with the long e sound?', 'baby', ['hat','cup'], 'The final y in baby sounds like the name of the letter e.', 'Listen to the last sound in each word.'),
    item('transfer', 'Which word in “We went home” has a long e sound?', 'We', ['went','home'], 'We has long e. Went has short e and home has long o.', 'Read each word on its own.'),
    item('transfer', 'Which pair of words both have a long e sound?', 'feet and leaf', ['red and green','hen and pen'], 'Feet and leaf both have long e even with different spellings.', 'Say both words in each pair.'),
    item('transfer', 'Choose the long e word that rhymes with deep.', 'sleep', ['step','slip'], 'Sleep and deep share the same ending sound.', 'Listen from the vowel to the end.'),
    item('reasoning', 'Why do beach and sheep belong in the same long e group?', 'Their vowel sounds match.', ['Their first letters match.','They both have two syllables.'], 'The ea in beach and the ee in sheep make the same vowel sound.', 'Listen to the middle of each word.'),
    item('reasoning', 'A child sorts head with heat because both have ea. Which word has long e?', 'Only heat', ['Only head','Both words'], 'Heat sounds like feet. Head sounds like bed.', 'Letters can make different sounds in different words.'),
  ]),
  family('compound-words', reading, 'Compound words', /\bcompound words?\b/, 'CCSS.L.2.4.d', 'Language', [
    'Two words can join to make a compound word. Rain and coat make raincoat.',
    'Look for the meaning of each small word. A raincoat is a coat that helps keep you dry in the rain.',
  ], [
    item('direct', 'Which two words join to make sunflower?', 'sun and flower', ['sun and flow','star and flower'], 'Sun and flower fit together to spell sunflower.', 'Look for two whole words.'),
    item('direct', 'Which word is a compound word?', 'snowman', ['snowy','snowing'], 'Snow and man can each stand alone as a word.', 'Find two smaller words that make sense on their own.'),
    item('direct', 'What word do you make by joining tooth and brush?', 'toothbrush', ['brushwood','toothpaste'], 'Putting tooth before brush makes toothbrush.', 'Keep the words in their given order.'),
    item('transfer', 'A box holds letters that come in the mail. Which compound word names it?', 'mailbox', ['lunchbox','mailbag'], 'Mail tells what goes inside the box.', 'Check the meaning of both parts.'),
    item('transfer', 'Change the word room in classroom to mate. Which new word do you get?', 'classmate', ['roommate','classwork'], 'Keep class and add mate to get classmate.', 'Replace the second part only.'),
    item('transfer', 'Which two words make a word for a cake cooked in a pan?', 'pan and cake', ['cup and cake','pan and lid'], 'A pancake is a flat cake often cooked in a pan.', 'Match both parts to clues in the question.'),
    item('reasoning', 'Why does playground make sense as a place for recess?', 'It is ground where children play.', ['It is a toy made of clay.','It is a field for growing food.'], 'Play describes the activity and ground names the place.', 'Think about what each smaller word means.'),
    item('reasoning', 'Why is football a compound word but jumping is not?', 'Foot and ball are both words.', ['Both words end with a letter.','Jumping has two syllables.'], 'Foot and ball stand alone. The ending ing is a word part.', 'Look for two parts that can each stand alone.'),
  ]),
  family('poetry', reading, 'Poetry', /\bpoetry\b/, 'CCSS.RL.2.4', 'Analyzing literary text', [
    'Read a poem aloud. Listen for a beat, repeated sounds and words that rhyme.',
    'Poems are written in lines. A group of lines is called a stanza. Some poems rhyme and others do not.',
  ], [
    item('direct', 'Which word rhymes with light at the end of a poem?', 'night', ['lamp','late'], 'Light and night have the same ending sound.', 'Listen to the vowel and the sounds after it.'),
    item('direct', 'What do we call a group of lines in a poem?', 'A stanza', ['A title','A cover'], 'A stanza groups lines together in a poem.', 'Think of the blocks of lines between blank spaces.'),
    item('direct', 'Which pair of words rhyme when read aloud?', 'boat and coat', ['fish and fin','kite and kind'], 'Boat and coat end with the same sound.', 'Listen closely to the ends of the words.'),
    item('transfer', 'Read “I see a bee up in a tree.” Which two words rhyme?', 'bee and tree', ['up and tree','a and bee'], 'Bee and tree both end in the long e sound.', 'Say each pair aloud.'),
    item('transfer', 'Read “Tap, tap, tap on the window.” What word is repeated?', 'Tap', ['window','on'], 'The word tap appears three times.', 'Find the word you hear again and again.'),
    item('transfer', 'Which ending makes a rhyme? “The sky is blue. My kite is ___.”', 'new', ['red','high'], 'Blue and new end with the same sound.', 'Listen to the last word of the first sentence.'),
    item('reasoning', 'Why might a poet write “Drip, drop, drip, drop” in a rain poem?', 'To make a beat like falling rain', ['To tell the time of day','To list different colors'], 'The repeated sounds help us hear the rhythm of raindrops.', 'Imagine the sound on a roof.'),
    item('reasoning', 'In “Soft snow slides silently,” how do the words sound alike?', 'They begin with the same sound.', ['They all rhyme.','They each have two beats.'], 'The repeated s sound gives the line a soft, quiet sound.', 'Pay attention to the start of each word.'),
  ]),
];
