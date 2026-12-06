// States and their main cities for the state-then-city pickers (A2 F9), used by the itinerary form and Places.
// Display data only: the server accepts any state and city text, and "Other" lets the rep type a city.
export const PLACES = {
  'Andhra Pradesh': ['Visakhapatnam', 'Vijayawada', 'Tirupati'],
  'Arunachal Pradesh': ['Itanagar', 'Tawang'],
  Assam: ['Guwahati', 'Jorhat', 'Tezpur', 'Dibrugarh'],
  Bihar: ['Patna', 'Gaya', 'Bodh Gaya'],
  Chhattisgarh: ['Raipur', 'Bastar'],
  Delhi: ['New Delhi'],
  Goa: ['Panaji', 'Margao'],
  Gujarat: ['Ahmedabad', 'Bhuj', 'Vadodara', 'Surat'],
  Haryana: ['Gurugram', 'Kurukshetra'],
  'Himachal Pradesh': ['Shimla', 'Dharamshala', 'Manali'],
  'Jammu and Kashmir': ['Srinagar', 'Jammu'],
  Jharkhand: ['Ranchi', 'Jamshedpur'],
  Karnataka: ['Bengaluru', 'Mysuru', 'Hampi', 'Mangaluru'],
  Kerala: ['Kochi', 'Thiruvananthapuram', 'Kozhikode', 'Munnar'],
  Ladakh: ['Leh'],
  'Madhya Pradesh': ['Bhopal', 'Indore', 'Khajuraho', 'Ujjain'],
  Maharashtra: ['Pune', 'Mumbai', 'Nagpur', 'Aurangabad'],
  Manipur: ['Imphal'],
  Meghalaya: ['Shillong', 'Cherrapunji'],
  Mizoram: ['Aizawl'],
  Nagaland: ['Kohima', 'Dimapur'],
  Odisha: ['Bhubaneswar', 'Puri', 'Konark'],
  Punjab: ['Amritsar', 'Chandigarh', 'Ludhiana'],
  Rajasthan: ['Jaipur', 'Udaipur', 'Jodhpur', 'Jaisalmer'],
  Sikkim: ['Gangtok'],
  'Tamil Nadu': ['Chennai', 'Madurai', 'Coimbatore', 'Puducherry'],
  Telangana: ['Hyderabad', 'Warangal'],
  Tripura: ['Agartala'],
  'Uttar Pradesh': ['Varanasi', 'Lucknow', 'Agra'],
  Uttarakhand: ['Dehradun', 'Rishikesh', 'Haridwar'],
  'West Bengal': ['Kolkata', 'Darjeeling', 'Shantiniketan'],
};

export const STATES = Object.keys(PLACES).sort();
export const OTHER = '__other__';

export function citiesFor(state) {
  return PLACES[state] || [];
}
